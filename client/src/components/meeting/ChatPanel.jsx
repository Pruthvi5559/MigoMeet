import { Avatar, Icon, Modal } from "../UI";
import Message from "../Message";
import { copy, time } from "../../utils";
import { Copy, ArrowDown, SmilePlus } from "lucide-react";
import { SendIcon, SmileIcon, XIcon } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
const EmojiPicker = React.lazy(() => import("emoji-picker-react"));

const messageReactionOptions = [
  String.fromCodePoint(0x1f44d),
  String.fromCodePoint(0x2764, 0xfe0f),
  String.fromCodePoint(0x1f602),
  String.fromCodePoint(0x1f44f),
  String.fromCodePoint(0x1f389),
];

const ChatPanel = ({
  isOpen,
  onClose,
  messages,
  loadOlder,
  loadingOlder,
  onSendMessage,
  onToggleMessageReaction,
  currentUser,
  peers,
  loaded,
  marker,
  historyError,
}) => {
  const [text, setText] = useState("");
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [failed, fail] = useState(false);
  const [popup, set] = useState(null);
  const [away, scroll] = useState(false);
  const list = useRef(null),
    position = useRef(0),
    input = useRef(null);
  const latest = messages.at(-1)?.id;
  function bottom() {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }
  useEffect(() => {
    if (isOpen && !away) bottom();
  }, [latest, isOpen, away]);
  React.useLayoutEffect(() => {
    if (!loadingOlder && position.current && list.current) {
      list.current.scrollTop += list.current.scrollHeight - position.current;
      position.current = 0;
    }
  }, [loadingOlder]);
  const draftId = useRef(null);
  const [sending, setSending] = useState(false);
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending || !text.trim()) return;
    draftId.current ??= crypto.randomUUID();
    setSending(true);
    try {
      if (await onSendMessage(text, draftId.current)) {
        draftId.current = null;
        setText("");
        scroll(false);
        fail(false);
      } else fail(true);
    } finally {
      setSending(false);
    }
  };

  if (!isOpen) return null;
  return (
    <aside className="chat">
      <div className="row spread">
        <h3>Meeting chat</h3>
        <Icon
          label="Close chat"
          onClick={() => {
            scroll(false);
            onClose();
          }}
        >
          <XIcon />
        </Icon>
      </div>
      <div
        ref={list}
        className="msgs"
        role="log"
        onScroll={(e) => {
          const el = e.currentTarget;
          scroll(el.scrollHeight - el.scrollTop - el.clientHeight > 60);
        }}
      >
        {loadOlder && (
          <button
            disabled={loadingOlder}
            onClick={() => {
              position.current = list.current.scrollHeight;
              loadOlder();
            }}
          >
            Load older messages
          </button>
        )}
        {historyError ? (
          <p role="alert">History unavailable. Rejoin to reload it.</p>
        ) : (
          !messages.length && <p>{loaded ? "No messages yet. Start the conversation." : "Loading chat…"}</p>
        )}
        {messages.map((m, i) => {
          const mine = m.senderId === currentUser.id;
          const grouped =
            i > 0 &&
            messages[i - 1].senderId === m.senderId &&
            new Date(m.timestamp) - new Date(messages[i - 1].timestamp) < 120000;
          const name = mine ? "You" : m.senderName;
          return (
            <React.Fragment key={m.id}>
              {marker != null && marker === m.id ? <div className="link">New messages</div> : null}
              <div className={"row msg " + (mine ? "mine" : "")}>
                {grouped ? (
                  <span className="spacer" />
                ) : (
                  <Avatar
                    name={name}
                    image={mine ? currentUser.image : peers.find((p) => p.userId === m.senderId)?.image}
                  />
                )}
                <div className="grower">
                  {!grouped && <strong>{name} </strong>}
                  <time>{time(m.timestamp)}</time>
                  <Message text={m.text} />
                  <div className="row flow">
                    {m.reactions?.map((r) => (
                      <button
                        key={r.emoji}
                        className="like"
                        aria-pressed={r.userIds?.includes(currentUser.id)}
                        onClick={() => onToggleMessageReaction(m.id, r.emoji)}
                      >
                        {r.emoji} {r.count}
                      </button>
                    ))}
                  </div>
                </div>
                <Icon label="React or copy message" onClick={() => set(m)}>
                  <SmilePlus size={16} />
                </Icon>
              </div>
            </React.Fragment>
          );
        })}
      </div>
      {popup && (
        <Modal title="Message actions" onClose={() => set(null)}>
          <div className="row flow">
            {messageReactionOptions.map((e) => (
              <Icon
                key={e}
                label={"React " + e}
                onClick={() => {
                  onToggleMessageReaction(popup.id, e);
                  set(null);
                }}
              >
                {e}
              </Icon>
            ))}
          </div>
          <button
            onClick={() => {
              copy(popup.text);
              set(null);
            }}
          >
            <Copy size={16} />
            Copy message
          </button>
        </Modal>
      )}
      {away && (
        <button onClick={bottom}>
          <ArrowDown size={16} />
          Latest
        </button>
      )}
      {isEmojiPickerOpen && (
        <Modal title="Emoji" onClose={() => setIsEmojiPickerOpen(false)}>
          <React.Suspense fallback="Loading…">
            <EmojiPicker
              width="100%"
              height="min(400px,55dvh)"
              onEmojiClick={({ emoji }) => {
                if (text.length + emoji.length <= 4000) {
                  setText(text + emoji);
                  draftId.current = null;
                  fail(false);
                }
                setIsEmojiPickerOpen(false);
                requestAnimationFrame(() => input.current?.focus());
              }}
            />
          </React.Suspense>
        </Modal>
      )}
      {failed && <p role="alert">Not confirmed. Retry with the send button.</p>}
      <form className="row composer" onSubmit={handleSubmit}>
        <input
          ref={input}
          aria-label="Message everyone"
          placeholder="Type a message..."
          maxLength={4000}
          readOnly={sending}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            draftId.current = null;
            fail(false);
          }}
        />
        <Icon disabled={sending} label="Open emoji picker" onClick={() => setIsEmojiPickerOpen(true)}>
          <SmileIcon />
        </Icon>
        <button
          aria-label={failed ? "Retry message" : "Send message"}
          disabled={!text.trim() || sending}
          className="icon blue"
        >
          {sending ? "…" : <SendIcon />}
        </button>
      </form>
    </aside>
  );
};
export default ChatPanel;
