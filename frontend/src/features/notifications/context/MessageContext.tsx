import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

export type MessageType = "error" | "success" | "info";

type Message = {
  text: string | null;
  type: MessageType;
  link?: { url: string; label: string };
};

/** How long each kind stays up: errors need time to be read and acted on. */
export const MESSAGE_TIMEOUTS: Record<MessageType, number> = { success: 4000, info: 5000, error: 8000 };

export const MessageContext = createContext<{
  message: Message;
  setMessage: (text: string, type?: MessageType, timeout?: number, link?: { url: string; label: string }) => void;
  clearMessage: () => void;
}>({
  message: { text: null, type: "info" },
  setMessage: () => {},
  clearMessage: () => {},
});

export const MessageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [message, setMessageState] = useState<Message>({ text: null, type: "info" });
  // One timer for the message on screen: a newer message is never cleared by an older one's timer.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const setMessage = useCallback(
    (text: string, type: MessageType = "info", timeout?: number, link?: { url: string; label: string }) => {
      stopTimer();
      setMessageState({ text, type, link });
      const ms = timeout ?? MESSAGE_TIMEOUTS[type];
      if (ms > 0) {
        timer.current = setTimeout(() => {
          timer.current = null;
          setMessageState({ text: null, type: "info" });
        }, ms);
      }
    },
    [],
  );

  const clearMessage = useCallback(() => {
    stopTimer();
    setMessageState({ text: null, type: "info" });
  }, []);

  useEffect(() => stopTimer, []);

  return (
    <MessageContext.Provider value={{ message, setMessage, clearMessage }}>
      {children}
    </MessageContext.Provider>
  );
};

export const useMessage = () => useContext(MessageContext);
