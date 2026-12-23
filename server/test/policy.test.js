import {test} from "node:test";
import assert from "node:assert/strict";
import {durationSeconds, limits, meetingIdPattern} from "../services/meetingPolicy.js";

test("plan defaults and meeting codes", () => {
    assert.deepEqual(limits("premium"), {monthlyLimit:null,maxParticipants:100});
    assert.deepEqual(limits(undefined), {monthlyLimit:30,maxParticipants:10});
    assert.equal(meetingIdPattern.test("abc-def-ghi"), true);
    assert.equal(meetingIdPattern.test("abc-def-ghi/"), false);
});
test("duration handles active, negative, invalid and fractional intervals", () => {
    const start = new Date(5000);
    assert.equal(durationSeconds(start,null),null);
    assert.equal(durationSeconds(start,"invalid"),null);
    assert.equal(durationSeconds(start,new Date(3000)),0);
    assert.equal(durationSeconds(start,new Date(6750)),1);
});

test("real LiveKit core room exposes the required media controls",async ()=>{
    const {createMediaRoom,remoteTracks} = await import("../../client/src/hooks/meetingMedia.js");
    const noop = ()=>{};
    const room = createMediaRoom(noop,noop,noop);
    try {
        for (const name of ["setCameraEnabled","setMicrophoneEnabled","setScreenShareEnabled"]) {
            assert.equal(typeof room.localParticipant[name],"function");
        }
        assert.deepEqual(remoteTracks(room,[]),[]);
    } finally {
        await room.disconnect(true);
    }
});
