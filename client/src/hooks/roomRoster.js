import toast from "react-hot-toast";

export function subscribeRoster(socket, peers, refreshRemoteUsers, setRaisedHands, setAdmitted, prefs) {
  const allUsers = (existingUsers) => {
    setAdmitted(true);
    peers.current = new Map(existingUsers.map((peer) => [peer.socketId, peer]));
    refreshRemoteUsers();
    const existingHands = existingUsers
      .filter((existingUser) => existingUser.raisedHand)
      .sort((a,b)=>a.handOrder-b.handOrder).map(({ socketId, userId, userName,handOrder }) => ({ socketId, userId, userName,handOrder }));
    setRaisedHands(existingHands);
  };
  socket.on("all-users", allUsers);

  let recent=0,total=0;
 function notice(text){
 const now=Date.now();total=now-recent<2000?total+1:1;recent=now;
 toast(total>1?total+" changes in People":text,{id:"presence",duration:2600})
 }
  const userJoined = (newUser) => {
    if (peers.current.has(newUser.socketId)) return;
    peers.current.set(newUser.socketId, newUser);
    refreshRemoteUsers();
    if (prefs.arrivals !== false) notice(`${newUser.userName} joined the meeting`);
    if (newUser.raisedHand) {
      setRaisedHands((current) =>
        current.some((hand) => hand.socketId === newUser.socketId)
          ? current
          : [
              ...current,
              { socketId: newUser.socketId, userId: newUser.userId, userName: newUser.userName,handOrder:newUser.handOrder },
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
  socket.on("participation-flags", updatePeer);

  const userLeft = ({ socketId, user: leftUser }) => {
    peers.current.delete(socketId);
    refreshRemoteUsers();
    setRaisedHands((current) => current.filter((hand) => hand.socketId !== socketId));
    if (leftUser && prefs.departures !== false)
      notice(`${leftUser.userName} left the meeting`);
  };
  socket.on("user-left", userLeft);

  return () => {
    socket.off("all-users", allUsers);
    socket.off("user-joined", userJoined);
    socket.off("user-toggled-audio", updatePeer);
    socket.off("user-toggled-video", updatePeer);
    socket.off("participation-flags", updatePeer);
    socket.off("user-left", userLeft);
  };
}
