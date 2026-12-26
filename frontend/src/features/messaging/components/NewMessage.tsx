import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@apollo/client/react";
import { useNavigate } from "react-router-dom";

import { ChevronLeftIcon, CloseIcon, MailIcon } from "features/common-ui/icons";
import { EMAIL_PERSON, FIND_PEOPLE_TO_MESSAGE, MESSAGE_PERSON, OPEN_MEDIA_CONTACTS } from "features/core/apollo/queries";
import type { InboxConversation } from "features/core/apollo/operationTypes";
import { userFacingError } from "features/core/userFacingError";

import { findEmailConversation } from "../utils/emailConversation";
import InboxAvatar from "./InboxAvatar";
import InboxComposer from "./InboxComposer";
import { newClientId } from "./InboxThread";
import { initialsOf } from "./OutreachDraft";
import "../inbox.css";

/** Someone to write to. With none of the three, only their phone number is saved. */
interface Recipient {
  key: string;
  name: string;
  detail: string;
  avatarUrl?: string | null;
  conversationId?: string;
  handle?: string | null;
  email?: string | null;
}

const EMAIL = /^[^@\s<>]+@[^@\s<>]+\.[a-z]{2,}$/i;
const SEARCH_AFTER_MS = 250;

interface NewMessageProps {
  conversations: InboxConversation[];
  onBack: () => void;
  onInboxChanged: () => Promise<{ data?: { myInbox: InboxConversation[] } }>;
}

/** Write to someone new: a contact, a conversation already open, or anyone on Open Media. */
const NewMessage: React.FC<NewMessageProps> = ({ conversations, onBack, onInboxChanged }) => {
  const navigate = useNavigate();
  const listId = useId();
  const toRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(0);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState("");
  // One id for this email, however often sending is tried, so it arrives once.
  const clientId = useRef(newClientId());

  // Their address book: never written to the cache this browser keeps.
  const contacts = useQuery(OPEN_MEDIA_CONTACTS, { fetchPolicy: "no-cache" });
  const q = query.trim().replace(/^@/, "").toLowerCase();
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(q.length >= 2 ? q : ""), SEARCH_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [q]);
  const people = useQuery(FIND_PEOPLE_TO_MESSAGE, { variables: { query: term }, skip: !term, fetchPolicy: "no-cache" });
  const [messagePerson, opening] = useMutation(MESSAGE_PERSON);
  const [emailPerson, sending] = useMutation(EMAIL_PERSON);

  const sections = useMemo(() => {
    const matches = (...texts: (string | null | undefined)[]) =>
      !q || q.split(/\s+/).every((word) => texts.some((text) => text?.toLowerCase().includes(word)));
    const saved: Recipient[] = (contacts.data?.openMediaContacts ?? [])
      .filter((c) => matches(c.name, c.handle, c.email))
      .map((c) => ({
        key: `contact-${c.id}`,
        name: c.name,
        detail: c.handle ? `@${c.handle}` : (c.email ?? "Only a phone number saved"),
        handle: c.handle,
        email: c.email,
      }));
    // Who can be written to first; the rest keep their place in the alphabet.
    saved.sort((a, b) => Number(!(a.handle || a.email)) - Number(!(b.handle || b.email)));
    const known = new Set(saved.map((r) => r.handle).filter(Boolean));
    const open: Recipient[] = q
      ? conversations
          .filter((c) => matches(c.title))
          .slice(0, 6)
          .map((c) => ({
            key: `conversation-${c.conversationId}`,
            name: c.title,
            detail: c.preview || (c.kind === "email" ? "Email" : "Open Media"),
            avatarUrl: c.avatarUrl,
            conversationId: c.conversationId,
          }))
      : [];
    const found: Recipient[] = (term && term === q ? (people.data?.findPeopleToMessage ?? []) : [])
      .filter((p) => !known.has(p.handle.toLowerCase()))
      .map((p) => ({ key: `person-${p.id}`, name: p.displayName || `@${p.handle}`, detail: `@${p.handle}`, avatarUrl: p.avatarUrl, handle: p.handle }));
    const typed = query.trim();
    const address: Recipient[] =
      EMAIL.test(typed) && !saved.some((r) => r.email?.toLowerCase() === typed.toLowerCase())
        ? [{ key: "address", name: typed, detail: "New email", email: typed }]
        : [];
    return [
      { title: "", rows: address },
      { title: "Your conversations", rows: open },
      { title: "Contacts", rows: saved },
      { title: "On Open Media", rows: found },
    ].filter((section) => section.rows.length);
  }, [q, query, term, conversations, contacts.data, people.data]);

  const options = useMemo(
    () => sections.flatMap((s) => s.rows).filter((r) => r.conversationId || r.handle || r.email),
    [sections],
  );
  const current = options[Math.min(active, options.length - 1)];
  const optionId = (key: string) => `${listId}-${key.replace(/[^\w-]/g, "_")}`;

  useEffect(() => {
    if (!recipient) toRef.current?.focus({ preventScroll: true });
  }, [recipient]);
  useEffect(() => {
    if (current) document.getElementById(optionId(current.key))?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the highlighted person changes
  }, [current?.key]);

  const goTo = (conversationId: string) =>
    navigate(`/messages/${encodeURIComponent(conversationId)}`, { replace: true });

  const choose = async (person: Recipient) => {
    if (opening.loading) return;
    setProblem("");
    if (person.conversationId) return goTo(person.conversationId);
    if (person.handle) {
      try {
        const { data } = await messagePerson({ variables: { handle: person.handle } });
        if (data) goTo(data.messagePerson.conversationId);
      } catch (error) {
        setProblem(userFacingError(error, `Couldn't start a conversation with ${person.name}.`));
      }
      return;
    }
    const existing = findEmailConversation(person.email, conversations.map((c) => c.conversationId));
    if (existing) return goTo(existing);
    if (person.email) setRecipient(person);
  };

  const send = async () => {
    const email = recipient?.email;
    if (!email || sending.loading) return;
    if (!subject.trim()) {
      setProblem("Add a subject first.");
      return;
    }
    setProblem("");
    try {
      const name = recipient.name === email ? null : recipient.name;
      await emailPerson({ variables: { email, name, subject: subject.trim(), content: body.trim(), clientId: clientId.current } });
    } catch (error) {
      setProblem(userFacingError(error, "Your email wasn't sent."));
      return;
    }
    // It's sent: from here a slow inbox only decides which page opens.
    const inbox = await onInboxChanged().catch(() => null);
    const id = findEmailConversation(email, (inbox?.data?.myInbox ?? []).map((c) => c.conversationId));
    if (id) goTo(id);
    else onBack();
  };

  const onToKey = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => Math.max(0, Math.min(options.length - 1, Math.min(index, options.length - 1) + step)));
    } else if (event.key === "Enter" && current) {
      event.preventDefault();
      void choose(current);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (query) setQuery("");
      else onBack();
    }
  };

  const searching = q.length >= 2 && (term !== q || people.loading);
  const loading = contacts.loading && !contacts.data;

  return (
    <section className="om-thread-pane om-new" data-testid="new-message" aria-label="New message">
      <header className="om-thread-header">
        <span className="om-header-side">
          <button type="button" className="om-icon-button om-back" onClick={onBack} aria-label="Back to messages">
            <ChevronLeftIcon />
          </button>
        </span>
        <h2 className="om-new-title">New message</h2>
        <span className="om-header-side" />
      </header>

      <div className="om-field">
        <label htmlFor={`${listId}-to`}>To</label>
        {recipient ? (
          <span className="om-to">
            {recipient.name}
            <button type="button" onClick={() => setRecipient(null)} aria-label={`Remove ${recipient.name}`}>
              <CloseIcon size="xs" />
            </button>
          </span>
        ) : (
          <input
            ref={toRef}
            id={`${listId}-to`}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onToKey}
            placeholder="Name, @handle or email"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={current ? optionId(current.key) : undefined}
            data-testid="new-message-to"
          />
        )}
      </div>
      {recipient ? (
        <div className="om-field">
          <label htmlFor={`${listId}-subject`}>Subject</label>
          <input
            id={`${listId}-subject`}
            value={subject}
            maxLength={200}
            autoFocus
            onChange={(event) => setSubject(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                bodyRef.current?.focus();
              }
            }}
          />
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="om-goal-error om-new-error">
          {problem}
        </p>
      ) : null}

      {recipient ? (
        <>
          <div className="om-thread-scroll" />
          <InboxComposer
            ref={bodyRef}
            value={body}
            onChange={setBody}
            onSend={() => void send()}
            sending={sending.loading}
            placeholder="Message"
            label={`Email ${recipient.name}`}
            hint="Sends as an email from your mailbox in Open Media. "
          />
        </>
      ) : (
        <div className="om-new-list" id={listId} role="listbox" aria-label="People" aria-busy={loading || searching}>
          {loading ? (
            [0, 1, 2, 3].map((index) => (
              <div key={index} className="om-row om-person om-row-skeleton" aria-hidden="true">
                <span className="om-avatar om-avatar-person om-skeleton" />
                <span className="om-row-main">
                  <span className="om-skeleton om-skeleton-line" style={{ width: `${34 - index * 4}%` }} />
                </span>
              </div>
            ))
          ) : (
            sections.map((section) => (
              <div key={section.title} role="group" aria-label={section.title || undefined}>
                {section.title ? <p className="om-section-label om-person-label">{section.title}</p> : null}
                {section.rows.map((person) => {
                  const reachable = Boolean(person.conversationId || person.handle || person.email);
                  return (
                    <button
                      key={person.key}
                      id={optionId(person.key)}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      className="om-row om-person"
                      aria-selected={current?.key === person.key}
                      disabled={!reachable || opening.loading}
                      data-reachable={reachable}
                      onMouseMove={() => {
                        const index = options.indexOf(person);
                        if (index >= 0 && index !== active) setActive(index);
                      }}
                      onClick={() => void choose(person)}
                    >
                      <InboxAvatar person name={person.name} initials={initialsOf(person.name)} url={person.avatarUrl} />
                      <span className="om-row-main">
                        <span className="om-row-name">{person.name}</span>
                        <span className="om-person-detail">{person.detail}</span>
                      </span>
                      {person.email && !person.handle ? <MailIcon className="om-row-kind" size="xs" /> : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
          {!loading && !sections.length ? (
            <div className="om-state" role="status">
              {searching ? (
                "Searching…"
              ) : contacts.error && !q ? (
                <>
                  <strong>Couldn&apos;t load your contacts</strong>
                  Search for someone, or try again.
                  <button type="button" className="om-pill-button" onClick={() => void contacts.refetch()}>
                    Try again
                  </button>
                </>
              ) : q ? (
                <>
                  <strong>No one found</strong>
                  Try their full name, @handle or email address.
                </>
              ) : (
                <>
                  <strong>No contacts yet</strong>
                  Type a name, @handle or email address.
                </>
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
};

export default NewMessage;
