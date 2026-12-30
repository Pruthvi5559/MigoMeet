import {Palette} from "./Reactions";
import { Avatar, Icon } from "../UI";
import Message from "../Message";
import { copy, time } from "../../utils";
import { Copy, ArrowDown, SmilePlus } from "lucide-react";
import { SendIcon, SmileIcon, XIcon } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
const EmojiPicker = React.lazy(() => import("emoji-picker-react"));

function Picker({anchor,close,choose}){
 const ref=useRef(null);
 // Search may replace the focused result before the next keystroke.
 useEffect(()=>{
 function escape(event){
 if(event.key!=="Escape"||event.isComposing||!ref.current?.open)return;
 event.preventDefault();
 event.stopPropagation();
 close();
 }
 window.addEventListener("keydown",escape,true);
 return ()=>window.removeEventListener("keydown",escape,true);
 },[close]);
 React.useLayoutEffect(()=>{
 const d=ref.current,v=window.visualViewport;
 function place(){
 const box=anchor.current?.getBoundingClientRect();
 const top=v?.offsetTop||0, height=v?.height||innerHeight;
 const mobile=innerWidth<700||height<500;
 const bottom=mobile?top+height:box.top-10;
 const h=Math.min(440,bottom-top-8);
 Object.assign(d.style,{height:h+"px",top:bottom-h+"px",left:mobile?"0px":Math.max(4,Math.min(innerWidth-350,box.right-275))+"px",width:mobile?"100%":"344px"});
 d.classList.toggle("short",h<300);
 }
 d.showModal();place();
 v?.addEventListener("resize",place);v?.addEventListener("scroll",place);window.addEventListener("resize",place);
 return ()=>{v?.removeEventListener("resize",place);v?.removeEventListener("scroll",place);window.removeEventListener("resize",place);d.close()}
 },[anchor]);
 return <dialog aria-label="Choose emoji" className="emojiSheet" ref={ref}
 onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
 <div className="row spread"><strong>Emoji</strong><Icon label="Done choosing emoji" onClick={close}><XIcon size={18}/></Icon></div>
 <React.Suspense fallback="Loading emoji…"><EmojiPicker theme="dark" emojiStyle="native" width="100%" height="100%" autoFocusSearch={false} previewConfig={{showPreview:false}} onEmojiClick={({emoji})=>choose(emoji)}/></React.Suspense>
 </dialog>
}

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
  historyError,retryHistory,
}) => {
  const [text, setText] = useState("");
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [failed, fail] = useState(false);
  const [popup, set] = useState(null);
  const [away, scroll] = useState(false);
  const list = useRef(null),
    position = useRef(0),
    input = useRef(null);
  const hold=useRef(null),caret=useRef([0,0]);
 function stop(){clearTimeout(hold.current)}
 useEffect(()=>stop,[]);
 function closePicker(){
 setIsEmojiPickerOpen(false);
 requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(...caret.current)})
 }
 function insert(emoji){
 const [start,end]=caret.current;
 const next=text.slice(0,start)+emoji+text.slice(end);
 if(next.length>4000)return;
 caret.current=[start+emoji.length,start+emoji.length];setText(next);draftId.current=null;fail(false)
 }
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

  if(!isOpen){
 if(popup)set(null);
 if(isEmojiPickerOpen)setIsEmojiPickerOpen(false);
 return null;
 }
  return (
    <aside className="chat">
      <div className="row spread">
        <h3>Meeting chat</h3>
        <Icon
          label="Close chat"
          onClick={() => {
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
          const el = e.currentTarget;savedScroll.current=el.scrollTop;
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
          <p role="alert">History unavailable. <button onClick={retryHistory}>Retry history</button></p>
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
              <div onPointerDown={e=>{
 if(e.pointerType!=="touch"||e.target.closest("button,a"))return;
 const anchor=e.currentTarget;
 hold.current=setTimeout(()=>set({...m,anchor}),500)
 }} onPointerUp={stop} onPointerCancel={stop} onPointerMove={stop} className={"row msg " + (mine ? "mine" : "")}>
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
                        key={r.emoji+"-"+r.count}
 aria-label={r.emoji+" · "+r.count+" reactions"}
 title={r.userIds?.map(id=>id===currentUser.id?"You":peers.find(p=>p.userId===id)?.userName).filter(Boolean).join(", ")}
                        className="like"
                        aria-pressed={r.userIds?.includes(currentUser.id)}
                        onClick={() => onToggleMessageReaction(m.id, r.emoji)}
                      >
                        {r.emoji} {r.count}
                      </button>
                    ))}
                  </div>
                </div>
                <Icon label="React or copy message" onClick={e => set({...m,anchor:e.currentTarget})}>
                  <SmilePlus size={16} />
                </Icon>
              </div>
            </React.Fragment>
          );
        })}
      </div>
      {popup && (
        <Palette anchor={popup.anchor} close={()=>set(null)} send={emoji=>onToggleMessageReaction(popup.id,emoji)} selected={popup.reactions?.filter(r=>r.userIds.includes(currentUser.id)).map(r=>r.emoji)}>
          <button
            onClick={() => {
              copy(popup.text);
              set(null);
            }}
          >
            <Copy size={16} />
            Copy message
          </button>
        </Palette>
      )}
      {away && (
        <button onClick={bottom}>
          <ArrowDown size={16} />
          Latest
        </button>
      )}
      {isEmojiPickerOpen && (
        <Picker anchor={input} close={closePicker} choose={insert}/>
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
        <Icon disabled={sending} label="Open emoji picker" onClick={() => {caret.current=[input.current.selectionStart,input.current.selectionEnd];setIsEmojiPickerOpen(true)}}>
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
