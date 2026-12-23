export const RoomEvent = new Proxy({}, {get: (_,key)=>key});
export const Track = {Source:{Camera:"camera",Microphone:"mic",ScreenShare:"screen"}};
window.stopped = [];
export class Room {
    remoteParticipants = new Map();
    listeners = {};
    on(name, listener){ this.listeners[name] = listener }
    removeAllListeners(){ this.listeners = {} }
    async connect(){window.currentRoom = this}
    async disconnect(){window.disconnected = true}
    localParticipant = {
        permissions:{canPublish:true},
        trackPublications:new Map(),
        getTrackPublication(source){return this.trackPublications.get(source)},
        async setMicrophoneEnabled(value){this.isMicrophoneEnabled=value; this.publish("mic",value)},
        async setCameraEnabled(value){
            if (value && sessionStorage.denyCamera) throw new Error("Denied");
            this.isCameraEnabled=value;
            this.publish("camera",value);
        },
        async setScreenShareEnabled(value){this.publish("screen",value)},
        publish(source,value){
            if(!value){this.trackPublications.delete(source);return}
            this.trackPublications.set(source,{track:{
                attach(element){element.dataset.source=source},
                detach(element){delete element.dataset.source},
                stop(){window.stopped.push(source)}
            }});
        }
    };
}
export const video = {};
export const createRoom = () => new Room();
