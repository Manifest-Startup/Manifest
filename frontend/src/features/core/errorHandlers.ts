import { createLogger } from 'features/core/logError';
import { userFacingError } from 'features/core/userFacingError';

const logger = createLogger('errorHandlers');

// Common error handling patterns
export const handleApiError = (
  error: any, 
  context: string, 
  setMessage: (message: string, type: 'error' | 'success' | 'info') => void,
  fallbackMessage = "Something went wrong. Try again."
) => {
  logger.error(`${context} failed:`, error);
  const errorMessage = userFacingError(error, fallbackMessage);
  setMessage(errorMessage, "error");
  return errorMessage;
};

// Handle navigation errors
export const handleNavigationError = (
  error: any,
  path: string,
  setMessage: (message: string, type: 'error' | 'success' | 'info') => void
) => {
  logger.error(`Navigation failed to ${path}:`, error);
  setMessage("Couldn't open that page. Try again.", "error");
};

// Handle form validation errors
export const handleValidationError = (
  field: string,
  message: string,
  setMessage: (message: string, type: 'error' | 'success' | 'info') => void
) => {
  logger.warn(`Validation error for ${field}:`, message);
  setMessage(message, "error");
};

// Handle authentication errors
export const handleAuthError = (
  error: any,
  setMessage: (message: string, type: 'error' | 'success' | 'info') => void
) => {
  logger.error("Authentication error:", error);
  
  let message = "Couldn't sign you in. Try again.";
  
  if (error?.status === 401) {
    message = "Your session ended. Sign in again to continue.";
  } else if (error?.status === 403) {
    message = "You don't have access to that. Sign in with the right account.";
  } else {
    message = userFacingError(error, message);
  }
  
  setMessage(message, "error");
};

// Handle network errors
export const handleNetworkError = (
  error: any,
  setMessage: (message: string, type: 'error' | 'success' | 'info') => void
) => {
  logger.error("Network error:", error);
  
  let message = "Couldn't reach Manifest. Check your connection and try again.";
  
  if (error?.status === 0) {
    message = "You seem to be offline. Check your connection and try again.";
  } else if (error?.status >= 500) {
    message = "Manifest is having trouble right now. Try again in a minute.";
  }
  
  setMessage(message, "error");
};

// Generic error handler with retry logic
export const handleErrorWithRetry = async <T>(
  operation: () => Promise<T>,
  context: string,
  setMessage: (message: string, type: 'error' | 'success' | 'info') => void,
  maxRetries = 3,
  retryDelay = 1000
): Promise<T | null> => {
  let lastError: any;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      logger.log(`${context} attempt ${attempt}/${maxRetries}`);
      const result = await operation();
      logger.log(`${context} succeeded on attempt ${attempt}`);
      return result;
    } catch (error) {
      lastError = error;
      logger.warn(`${context} failed on attempt ${attempt}:`, error);
      
      if (attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, retryDelay * attempt));
      }
    }
  }
  
  logger.error(`${context} failed after ${maxRetries} attempts:`, lastError);
  handleApiError(lastError, context, setMessage);
  return null;
}; 