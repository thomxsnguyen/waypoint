export function ChatHeader({
  context,
  close,
}: {
  context?: string;
  close: () => void;
}) {
  return (
    <header className="chat-header">
      <span className="chat-mark" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          width="24"
          height="24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="m16.5 7.5-3 6-6 3 3-6z" />
        </svg>
      </span>
      <div>
        <strong>Ask Waypoint</strong>
        {context && <small>{context}</small>}
      </div>
      <button
        type="button"
        className="chat-close"
        aria-label="Close assistant"
        onClick={close}
      >
        ×
      </button>
    </header>
  );
}
export function ChatSend({ disabled }: { disabled: boolean }) {
  return (
    <button
      type="submit"
      className="chat-send"
      aria-label="Send"
      title="Send message"
      disabled={disabled}
    >
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 19V5m-6 6 6-6 6 6" />
      </svg>
    </button>
  );
}
