import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ApiAccessSection from '../ApiAccessSection';

global.fetch = jest.fn();

const mockFetch = global.fetch as jest.MockedFunction<typeof global.fetch>;

describe('ApiAccessSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.setItem('access_token', 'test-token');
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('Loading State', () => {
    it('shows loading skeleton initially', () => {
      mockFetch.mockImplementation(() => new Promise(() => {}));
      
      const { container } = render(<ApiAccessSection />);
      
      expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
    });
  });

  describe('Empty State', () => {
    it('shows empty state when no API keys exist', async () => {
      mockFetch.mockImplementation((url) => {
        if (url === '/api/keys/clients') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ usage: { tier: 'free', requests_used: 0, requests_limit: 1000, tokens_used: 0, rate_limit_per_minute: 10 } })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);

      await waitFor(() => {
        expect(screen.getByText(/No API keys yet/i)).toBeInTheDocument();
      });
    });
  });

  describe('API Access UI', () => {
    it('displays API Access heading', async () => {
      mockFetch.mockImplementation((url) => {
        if (url === '/api/keys/clients') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ usage: { tier: 'free', requests_used: 50, requests_limit: 1000, tokens_used: 0, rate_limit_per_minute: 10 } })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);

      await waitFor(() => {
        expect(screen.getByText('API access')).toBeInTheDocument();
      });
    });

    it('displays View API Docs link', async () => {
      mockFetch.mockImplementation((url) => {
        if (url === '/api/keys/clients') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ usage: { tier: 'free', requests_used: 0, requests_limit: 1000, tokens_used: 0, rate_limit_per_minute: 10 } })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);

      await waitFor(() => {
        expect(screen.getByText('View API Docs')).toBeInTheDocument();
      });
    });

    it('shows Create Key button', async () => {
      mockFetch.mockImplementation((url) => {
        if (url === '/api/keys/clients') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ usage: { tier: 'free', requests_used: 0, requests_limit: 1000, tokens_used: 0, rate_limit_per_minute: 10 } })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);

      await waitFor(() => {
        expect(screen.getByText('Create Key')).toBeInTheDocument();
      });
    });
  });

  describe('Usage Display', () => {
    it('shows monthly usage progress', async () => {
      mockFetch.mockImplementation((url) => {
        if (url === '/api/keys/clients') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ 
              usage: { 
                tier: 'free', 
                requests_used: 500, 
                requests_limit: 1000, 
                tokens_used: 0, 
                rate_limit_per_minute: 10 
              } 
            })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);

      await waitFor(() => {
        expect(screen.getByText('Monthly usage')).toBeInTheDocument();
        expect(screen.getByText(/500/)).toBeInTheDocument();
      });
    });
  });

  describe('Create Key Modal', () => {
    it('opens modal when Create Key is clicked', async () => {
      mockFetch.mockImplementation((url) => {
        if (url === '/api/keys/clients') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ usage: { tier: 'free', requests_used: 0, requests_limit: 1000, tokens_used: 0, rate_limit_per_minute: 10 } })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);

      await waitFor(() => {
        expect(screen.getByText('Create Key')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Create Key'));

      await waitFor(() => {
        expect(screen.getByText('Create API Key')).toBeInTheDocument();
        expect(screen.getByText('Key name')).toBeInTheDocument();
      });
    });
  });

  describe('Recent sign-in', () => {
    it('asks for a fresh Open Media sign-in when the backend requires step-up', async () => {
      mockFetch.mockImplementation((url, init) => {
        if (url === '/api/keys/clients' && (!init || init.method !== 'POST')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [{ id: 'c1', name: 'Default', tier: 'free', status: 'active', keys: [] }] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ usage: { tier: 'free', requests_used: 0, requests_limit: 1000, tokens_used: 0, rate_limit_per_minute: 10 } })
          } as Response);
        }
        if (url === '/api/keys/keys') {
          return Promise.resolve({
            ok: false,
            status: 401,
            headers: new Headers({ 'X-Step-Up-Required': '1' }),
            json: () => Promise.resolve({ detail: 'Re-authentication required' })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);
      await waitFor(() => expect(screen.getByText('Create Key')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Create Key'));
      fireEvent.change(await screen.findByPlaceholderText('e.g., Production Key'), { target: { value: 'CI' } });
      fireEvent.click(screen.getAllByRole('button', { name: /create/i }).pop() as HTMLElement);

      const link = await screen.findByTestId('api-keys-sign-in-again');
      expect(link).toHaveAttribute('href', '/api/auth/open-media/start?next=%2Faccount');
      expect(screen.queryByText('Failed to create API key')).not.toBeInTheDocument();
    });
  });

  describe('Pricing', () => {
    it('shows no paid plans or prices', async () => {
      mockFetch.mockImplementation((url) => {
        if (url === '/api/keys/clients') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ clients: [] })
          } as Response);
        }
        if (url === '/api/keys/usage') {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ usage: { tier: 'free', requests_used: 0, requests_limit: 1000, tokens_used: 0, rate_limit_per_minute: 10 } })
          } as Response);
        }
        return Promise.reject(new Error('Unknown URL'));
      });

      render(<ApiAccessSection />);

      expect(await screen.findByText('Monthly usage')).toBeInTheDocument();
      expect(screen.queryByText('Upgrade your plan')).not.toBeInTheDocument();
      expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
    });
  });
});
