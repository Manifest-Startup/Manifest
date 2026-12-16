import React, { useCallback, useState } from 'react';
import { useMutation, useLazyQuery } from '@apollo/client/react';
import { CREATE_INVESTMENT, CALCULATE_SWEAT_EQUITY } from 'features/core/apollo/queries';
import Button from 'features/common-ui/Button';
import Dialog from 'features/common-ui/Dialog';
import { userFacingError } from "features/core/userFacingError";
import InlineMessage from "features/common-ui/InlineMessage";

interface InvestmentModalProps {
  ideaId: string;
  ideaTitle: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  /** Kept for callers; the dialog follows the app theme. */
  tone?: 'light' | 'dark';
}

type Kind = 'cash' | 'sweat' | 'both';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'sweat', label: 'Time' },
  { value: 'both', label: 'Both' },
];

/**
 * Record a contribution to someone else's idea. It is a record only: the idea's owner
 * confirms it, and it is not an investment, an agreement or a payment.
 */
const InvestmentModal: React.FC<InvestmentModalProps> = ({ ideaId, ideaTitle, isOpen, onClose, onSuccess }) => {
  const [kind, setKind] = useState<Kind>('cash');
  const [cashAmount, setCashAmount] = useState('');
  const [sweatHours, setSweatHours] = useState('');
  const [hourlyRate, setHourlyRate] = useState('50');
  const [equityPercentage, setEquityPercentage] = useState('');
  const [role, setRole] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createInvestment] = useMutation(CREATE_INVESTMENT);
  const [calculateSweatEquity, { data: sweatCalc }] = useLazyQuery(CALCULATE_SWEAT_EQUITY);

  const handleSweatHoursChange = useCallback(
    (value: string) => {
      setSweatHours(value);
      const hours = parseFloat(value);
      const rate = parseFloat(hourlyRate);
      if (!isNaN(hours) && !isNaN(rate) && hours > 0) {
        calculateSweatEquity({ variables: { hours, hourlyRate: rate, totalValuation: 100000 } });
      }
    },
    [hourlyRate, calculateSweatEquity],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      await createInvestment({
        variables: {
          input: {
            ideaId,
            cashAmount: parseFloat(cashAmount) || 0,
            sweatEquityHours: parseFloat(sweatHours) || 0,
            hourlyRate: parseFloat(hourlyRate) || 50,
            equityPercentage: parseFloat(equityPercentage) || 0,
            investmentType: kind,
            role: role || null,
            notes: notes || null,
          },
        },
      });
      onSuccess?.();
      onClose();
      setCashAmount('');
      setSweatHours('');
      setEquityPercentage('');
      setRole('');
      setNotes('');
    } catch (err) {
      setError(userFacingError(err, 'The record could not be saved. Try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const field = (id: string, label: string, input: React.ReactNode, hint?: string) => (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-theme-primary">
        {label}
      </label>
      {input}
      {hint ? <p className="mt-1 text-xs text-theme-secondary">{hint}</p> : null}
    </div>
  );

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Record a contribution"
      description={ideaTitle}
      testId="investment-modal"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-theme-secondary">
          A record of what you put in, for the idea&apos;s owner to confirm. It is not an investment, an agreement or
          a payment, and recognition is not ownership: it creates no equity or right to be paid.
        </p>

        <fieldset>
          <legend className="mb-2 block text-sm font-medium text-theme-primary">What you contributed</legend>
          <div className="flex gap-2" role="group">
            {KINDS.map(({ value, label }) => (
              <Button
                key={value}
                variant={kind === value ? 'primary' : 'secondary'}
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>

        {(kind === 'cash' || kind === 'both') &&
          field(
            'contribution-cash',
            'Cash amount ($)',
            <input
              id="contribution-cash"
              type="number"
              inputMode="decimal"
              value={cashAmount}
              onChange={(e) => setCashAmount(e.target.value)}
              className="manifest-field"
              placeholder="10000"
              min="0"
              step="100"
              data-testid="investment-cash-amount"
            />,
          )}

        {(kind === 'sweat' || kind === 'both') && (
          <>
            {field(
              'contribution-hours',
              'Hours contributed',
              <input
                id="contribution-hours"
                type="number"
                inputMode="decimal"
                value={sweatHours}
                onChange={(e) => handleSweatHoursChange(e.target.value)}
                className="manifest-field"
                placeholder="100"
                min="0"
              />,
            )}
            {field(
              'contribution-rate',
              'Hourly rate ($)',
              <input
                id="contribution-rate"
                type="number"
                inputMode="decimal"
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                className="manifest-field"
                placeholder="50"
                min="0"
              />,
            )}
            {sweatCalc?.calculateSweatEquity && (
              <p className="manifest-panel-muted rounded-lg p-3 text-sm text-theme-secondary" role="status">
                Time at that rate: <strong className="text-theme-primary">
                  ${sweatCalc.calculateSweatEquity.sweatValue.toLocaleString()}
                </strong>
              </p>
            )}
          </>
        )}

        {field(
          'contribution-share',
          'Share already agreed with the owner, if any (%)',
          <input
            id="contribution-share"
            type="number"
            inputMode="decimal"
            value={equityPercentage}
            onChange={(e) => setEquityPercentage(e.target.value)}
            className="manifest-field"
            placeholder="0"
            min="0"
            max="100"
            step="0.1"
            data-testid="investment-equity"
          />,
          'Only if you have a separate written agreement. Manifest does not create one.',
        )}
        {field(
          'contribution-role',
          'Role (optional)',
          <input
            id="contribution-role"
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="manifest-field"
            placeholder="Advisor, designer, engineer…"
          />,
        )}
        {field(
          'contribution-notes',
          'Notes (optional)',
          <textarea
            id="contribution-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="manifest-field"
            rows={3}
          />,
        )}

        {error ? (
          <InlineMessage tone="error">{error}</InlineMessage>
        ) : null}

        <div className="flex gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} className="flex-1" data-testid="investment-cancel">
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting} className="flex-1" data-testid="investment-submit">
            {isSubmitting ? 'Saving…' : 'Save record'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export default InvestmentModal;
