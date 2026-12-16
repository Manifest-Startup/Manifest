import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import InvestmentModal from '../InvestmentModal';
import { CREATE_INVESTMENT, CALCULATE_SWEAT_EQUITY } from 'features/core/apollo/queries';

const mockOnClose = jest.fn();
const mockOnSuccess = jest.fn();

const createInvestmentMock = {
  request: {
    query: CREATE_INVESTMENT,
    variables: {
      input: {
        ideaId: 'idea-123',
        cashAmount: 10000,
        sweatEquityHours: 0,
        hourlyRate: 50,
        equityPercentage: 5,
        investmentType: 'cash',
        role: null,
        notes: null
      }
    }
  },
  result: {
    data: {
      createInvestment: {
        investmentId: 'inv-123',
        ideaId: 'idea-123',
        investorId: 'user-456',
        cashAmount: 10000,
        sweatEquityHours: 0,
        sweatEquityValue: 0,
        equityPercentage: 5,
        investmentType: 'cash',
        role: null,
        status: 'pending',
        notes: null,
        createdAt: '2025-01-01T00:00:00Z',
        investorName: 'Test User',
        investorAvatar: null
      }
    }
  }
};

const calculateSweatEquityMock = {
  request: {
    query: CALCULATE_SWEAT_EQUITY,
    variables: {
      hours: 100,
      hourlyRate: 50,
      totalValuation: 100000
    }
  },
  result: {
    data: {
      calculateSweatEquity: {
        sweatValue: 5000,
        equityPercentage: 5,
        hours: 100,
        hourlyRate: 50
      }
    }
  }
};

const renderModal = (
  isOpen = true,
  mocks = [createInvestmentMock, calculateSweatEquityMock],
  tone: 'light' | 'dark' = 'light',
) => {
  return render(
    <MockedProvider mocks={mocks} addTypename={false}>
      <InvestmentModal
        ideaId="idea-123"
        ideaTitle="Test Startup Idea"
        isOpen={isOpen}
        onClose={mockOnClose}
        onSuccess={mockOnSuccess}
        tone={tone}
      />
    </MockedProvider>
  );
};

describe('InvestmentModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders nothing when closed', () => {
    renderModal(false);
    expect(screen.queryByText('Record a contribution')).not.toBeInTheDocument();
  });

  it('is a labelled dialog that says it is only a record', () => {
    renderModal();
    const dialog = screen.getByRole('dialog', { name: 'Record a contribution' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Test Startup Idea')).toBeInTheDocument();
    expect(screen.getByText(/not an investment, an agreement or\s+a payment/)).toBeInTheDocument();
    expect(screen.getByText(/recognition is not ownership/)).toBeInTheDocument();
  });

  it('marks the selected kind with aria-pressed', () => {
    renderModal();
    expect(screen.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Time' }));
    expect(screen.getByRole('button', { name: 'Time' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Hours contributed')).toBeInTheDocument();
    expect(screen.getByLabelText('Hourly rate ($)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Cash amount ($)')).not.toBeInTheDocument();
  });

  it('shows cash and time fields for Both', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Both' }));
    expect(screen.getByLabelText('Cash amount ($)')).toBeInTheDocument();
    expect(screen.getByLabelText('Hours contributed')).toBeInTheDocument();
  });

  it('closes on Cancel, the close button and Escape', () => {
    renderModal();
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(mockOnClose).toHaveBeenCalledTimes(3);
  });

  it('saves a cash record', async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('Cash amount ($)'), { target: { value: '10000' } });
    fireEvent.change(screen.getByLabelText(/Share already agreed/), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save record' }));
    await waitFor(() => {
      expect(mockOnSuccess).toHaveBeenCalled();
    });
  });

  it('labels the optional fields', () => {
    renderModal();
    expect(screen.getByLabelText('Role (optional)')).toBeInTheDocument();
    expect(screen.getByLabelText('Notes (optional)')).toBeInTheDocument();
  });
});
