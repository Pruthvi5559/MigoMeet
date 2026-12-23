import toast from "react-hot-toast";

export function subscribeRoster(socket, peers, refreshRemoteUsers, setRaisedHands, setAdmitted, prefs) {
  const allUsers = (existingUsers) => {
    setAdmitted(true);
    peers.current = new Map(existingUsers.map((peer) => [peer.socketId, peer]));
    refreshRemoteUsers();
    const existingHands = existingUsers
      .filter((existingUser) => existingUser.raisedHand)
      .map(({ socketId, userId, userName }) => ({ socketId, userId, userName }));
    setRaisedHands(existingHands);
  };
  socket.on("all-users", allUsers);

  const userJoined = (newUser) => {
    if (peers.current.has(newUser.socketId)) return;
    peers.current.set(newUser.socketId, newUser);
    refreshRemoteUsers();
    if (prefs.arrivals !== false) toast(`${newUser.userName} joined the meeting`, { id: "arrival" });
    if (newUser.raisedHand) {
      setRaisedHands((current) =>
        current.some((hand) => hand.socketId === newUser.socketId)
          ? current
          : [
              ...current,
              { socketId: newUser.socketId, userId: newUser.userId, userName: newUser.userName },
            ],
      );
    }
  };
  socket.on("user-joined", userJoined);

  const updatePeer = (patch) => {
    const peer = peers.current.get(patch.socketId);
    if (!peer) return;
    peers.current.set(peer.socketId, { ...peer, ...patch });
    refreshRemoteUsers();
  };
  socket.on("user-toggled-audio", updatePeer);
  socket.on("user-toggled-video", updatePeer);

  const userLeft = ({ socketId, user: leftUser }) => {
    peers.current.delete(socketId);
    refreshRemoteUsers();
    setRaisedHands((current) => current.filter((hand) => hand.socketId !== socketId));
    if (leftUser && prefs.departures !== false)
      toast(`${leftUser.userName} left the meeting`, { id: "departure" });
  };
  socket.on("user-left", userLeft);

  return () => {
    socket.off("all-users", allUsers);
    socket.off("user-joined", userJoined);
    socket.off("user-toggled-audio", updatePeer);
    socket.off("user-toggled-video", updatePeer);
    socket.off("user-left", userLeft);
  };
}
