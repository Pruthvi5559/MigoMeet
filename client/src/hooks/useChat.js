import { useCallback, useState } from "react";
import { useRef } from "react";
import { useEffect } from "react";
import toast from "react-hot-toast";
import { socket } from "../config/socket";

export const useChat = (roomId, user, notify) => {
  const userId = user?.id;

  const [loaded, mark] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [before, setBefore] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [messages, setMessages] = useState([]);
  const [marker, setMarker] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isChatOpen, setIsChatOpen] = useState(false);

  const isChatOpenRef = useRef(isChatOpen);
  useEffect(() => {
    isChatOpenRef.current = isChatOpen;
  }, [isChatOpen]);

  useEffect(() => {
    if (!roomId) return;
    const seen = new Set();
    const sort = (list) =>
      list.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp) || Number(a.id) - Number(b.id));
    const handleReceiveMessage = (message) => {
      if (seen.has(String(message.id))) return;
      seen.add(String(message.id));
      setMessages((prev) => sort([...prev, message]));
      if (message.senderId !== userId && !isChatOpenRef.current) {
        if (notify !== false) toast("New chat message", { id: "chat" });
        setMarker((id) => id ?? message.id);
        setUnreadCount((prev) => prev + 1);
      }
    };
    const handleChatHistory = (history, next) => {
      setHistoryError(false);
      mark(true);
      setBefore(next ?? null);
      const restored = Array.isArray(history) ? history : [];
      const ids = new Set(restored.map((message) => String(message.id)));
      ids.forEach((id) => seen.add(id));
      setMessages((previous) =>
        sort([...restored, ...previous.filter((message) => !ids.has(String(message.id)))]),
      );
    };
    const handleMessageReactions = ({ messageId, reactions }) => {
      setMessages((previous) =>
        previous.map((message) =>
          String(message.id) === String(messageId)
            ? { ...message, reactions: Array.isArray(reactions) ? reactions : [] }
            : message,
        ),
      );
    };
    const onOlder = (history, next) => {
      handleChatHistory(history, next);
      setLoadingOlder(false);
    };
    const onError = ({ message }) => {
      if (message === "Could not load chat history.") setHistoryError(true);
    };
    socket.on("meeting-action-error", onError);
    socket.on("older-messages", onOlder);
    socket.on("receive-message", handleReceiveMessage);
    socket.on("chat-history", handleChatHistory);
    socket.on("message-reactions-updated", handleMessageReactions);

    return () => {
      socket.off("meeting-action-error", onError);
      socket.off("older-messages", onOlder);
      socket.off("receive-message", handleReceiveMessage);
      socket.off("chat-history", handleChatHistory);
      socket.off("message-reactions-updated", handleMessageReactions);
    };
  }, [roomId, userId, notify]);

  const sendMessage = useCallback(
    async (text, id) => {
      if (!text.trim() || text.length > 4000 || !userId || !socket.connected) return false;
      try {
        const saved = await socket
          .timeout(15000)
          .emitWithAck("send-message", { roomId, message: { id, text: text.trim() } });
        if (saved) return true;
      } catch {
        // Keep the draft and its id for a safe retry after a lost acknowledgement.
      }
      toast.error("Message not confirmed. Please retry.");
      return false;
    },
    [roomId, userId],
  );

  const toggleMessageReaction = useCallback(
    (messageId, emoji) => {
      if (!socket.connected || !roomId || !user?.id || !messageId) return;
      socket.emit("toggle-message-reaction", { roomId, messageId, emoji });
    },
    [roomId, user?.id],
  );

  const toggleChat = useCallback(() => {
    if (isChatOpenRef.current) setMarker(null);
    setUnreadCount(0);
    setIsChatOpen((prev) => !prev);
  }, []);

  return {
    historyError,
    marker,
    loaded,
    messages,
    loadingOlder,
    loadOlder: before
      ? () => {
          if (!socket.connected || loadingOlder) return;
          setLoadingOlder(true);
          socket.timeout(15000).emit("load-older", { roomId, before }, (err, ok) => {
            setLoadingOlder(false);
            if (err || !ok) toast.error("Could not load older messages.");
          });
        }
      : null,
    sendMessage,
    toggleMessageReaction,
    unreadCount,
    isChatOpen,
    toggleChat,
  };
};
