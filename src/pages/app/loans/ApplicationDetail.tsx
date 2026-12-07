import { useParams } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { DocumentGrid, type DocItem } from '../../../components/admin/Documents';
import { PageHeader } from '../../../components/PageHeader';
import { EmptyState, Notice, Pill } from '../../../components/ui/Bits';
import { Button } from '../../../components/ui/Button';
import { Card, DetailRows, SectionHeader } from '../../../components/ui/Card';
import { useDialogs } from '../../../components/ui/Dialogs';
import { PageSpinner } from '../../../components/ui/Spinner';
import { useAction } from '../../../hooks/useAction';
import { useApplication, useEligibility, useRefresh } from '../../../hooks/queries';
import { loansApi } from '../../../lib/api/endpoints';
import { eachInstalment, feeRateLabel, instalmentsPhrase, loanLengthDetail, loanPreview } from '../../../lib/finance';
import { asDayTime, naira } from '../../../lib/format';
import { applicationTone } from '../../../lib/labels';
import { useSettings } from '../../../state/settings';
import { TermsToAnswer } from './Loans';

const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;

/** One application in full: what was asked for, what was sent with it, and what became of it. */
export default function ApplicationDetail() {
  const { id = '' } = useParams();
  const app = useApplication(id);
  const s = useSettings();
  const e = useEligibility().data;
  const dialogs = useDialogs();
  const refresh = useRefresh();
  const { busy, run } = useAction();

  if (app.isLoading) return <PageSpinner />;
  const a = app.data;
  if (!a) return <EmptyState icon={<ClipboardList />} title="Application not found" action={<Button to="/app/loans">Back to loans</Button>} />;

  const offer = a.offer;
  const amount = offer?.amount ?? a.amount;
  const months = offer ? offer.months : a.tenureMonths;
  // Figures are worked out while it is still open; once approved the loan itself has the real ones.
  const live = a.status === 'PENDING' || a.status === 'OFFERED';
  const terms = e?.groupPricing ? { ...s, lending: s.groupLending } : s;
  const p = live ? loanPreview(terms, amount, months, a.repaymentFrequency, undefined, offer) : null;

  const docs: DocItem[] = (a.documents ?? []).map((d, i) => ({
    key: `d${i}`,
    label: d.label,
    url: d.url,
    contentType: d.contentType,
    sizeBytes: d.sizeBytes,
    note: a.statementPassword && d.label === 'Bank statement' ? `Password: ${a.statementPassword}` : undefined,
  }));

  const withdraw = async () => {
    const ok = await dialogs.confirm({
      title: 'Withdraw this application?',
      message: 'It stops being reviewed. You can apply again later.',
      confirmLabel: 'Withdraw',
      danger: true,
    });
    if (ok && (await run(() => loansApi.withdrawApplication(a.id), 'Application withdrawn'))) {
      await refresh.loans();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        back="/app/loans"
        backLabel="Loans"
        eyebrow="Loan application"
        title={`${naira(a.amount)} · ${a.purpose}`}
        subtitle={`Sent ${asDayTime(a.submittedAt)}`}
        actions={
          <>
            <Pill tone={applicationTone(a.status)}>{a.statusLabel}</Pill>
            {a.status === 'PENDING' && (
              <Button variant="subtle" disabled={busy} onClick={() => void withdraw()}>
                Withdraw
              </Button>
            )}
            {a.loanId && <Button to={`/app/loans/${a.loanId}`}>View loan</Button>}
          </>
        }
      />

      {a.rejectionReason && <Notice tone="danger" title="Declined">{a.rejectionReason}</Notice>}
      {a.status === 'TERMS_DECLINED' && <Notice tone="info">You turned down the new terms, so nothing was lent and this application is closed.</Notice>}
      {a.status === 'OFFERED' && offer && <TermsToAnswer a={a} s={s} e={e} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionHeader title="The loan" />
          <DetailRows
            rows={[
              ['Amount asked for', naira(a.amount)],
              offer && offer.amount != null && offer.amount !== a.amount ? ['Amount offered', naira(offer.amount)] : null,
              ['Length asked for', loanLengthDetail(a.repaymentFrequency, a.tenureMonths)],
              offer && offer.months !== a.tenureMonths ? ['Length offered', loanLengthDetail(a.repaymentFrequency, offer.months)] : null,
              ['Repaid', instalmentsPhrase(a.repaymentFrequency, months)],
              ['Purpose', a.purpose],
              offer ? ['Interest (flat)', pct(offer.flatRate)] : p ? ['Interest (flat)', pct(p.rate)] : null,
              p ? [eachInstalment(p.frequency), `${naira(p.each)} (${naira(p.base)} + ${naira(p.instalmentFee)} fee)`] : null,
              p ? [`Transaction fees (${feeRateLabel(p.feeRate)} of each repayment)`, naira(p.fees)] : null,
              p ? ['Total to repay', naira(p.total)] : null,
              p ? ['Management fee', naira(p.fee)] : null,
              p ? { label: 'Paid into your wallet', value: naira(p.net), bold: true } : null,
            ]}
          />
        </Card>
        <Card>
          <SectionHeader title="Your business" />
          <DetailRows
            rows={[
              ['Name', a.businessName],
              a.businessAddress ? ['Address', a.businessAddress] : null,
              a.monthlyIncome != null ? ['Monthly income', naira(a.monthlyIncome)] : null,
            ]}
          />
          <SectionHeader title="Progress" className="mt-5" />
          <DetailRows
            rows={[
              ['Sent', asDayTime(a.submittedAt)],
              offer ? ['New terms sent', asDayTime(offer.offeredAt)] : null,
              offer?.agreedAt ? ['You agreed', asDayTime(offer.agreedAt)] : null,
              a.reviewedAt ? [a.status === 'CANCELLED' ? 'Withdrawn' : 'Decided', asDayTime(a.reviewedAt)] : null,
              ['Status', a.statusLabel],
            ]}
          />
          {offer?.note && <Notice tone="info" className="mt-3">{offer.note}</Notice>}
        </Card>
      </div>

      {(a.guarantors?.length ?? 0) > 0 && (
        <Card>
          <SectionHeader title={a.guarantors!.length > 1 ? 'Guarantors' : 'Guarantor'} />
          <div className="grid gap-4 md:grid-cols-2">
            {a.guarantors!.map((g, i) => (
              <DetailRows
                key={i}
                rows={[
                  ['Name', g.fullName],
                  ['Relationship', g.relationship],
                  ['Phone', g.phone],
                  ['BVN', g.bvn],
                  ['Address', `${g.address}, ${g.localGovernment}, ${g.state}`],
                  ['Landmark', g.landmark],
                  g.occupation ? ['Occupation', g.occupation] : null,
                  g.email ? ['Email', g.email] : null,
                ]}
              />
            ))}
          </div>
        </Card>
      )}

      <Card>
        <SectionHeader title="Documents you sent" />
        <DocumentGrid items={docs} />
      </Card>
    </div>
  );
}
