# Vertex Meet

A React and Node.js meeting application with a device lobby, WebRTC audio and video, screen sharing, room chat, participant presence, and browser-local recording.

## Run locally

Use Node.js 20 or newer and npm.

```sh
npm ci
npm run dev
```

Open [http://localhost:3001](http://localhost:3001). Enter a name, optionally enable your devices, and join. Copy the invite link to open the same room in another browser. For local testing, use a second browser profile or private window.

The development command watches the React bundle. Refresh the browser after editing. If port 3001 is busy, development mode tries the next available port through 3011. Open the URL printed in the terminal. To select a port explicitly in PowerShell, run `$env:PORT=3002; npm run dev`. An explicit port is honored without fallback.

## Build and run

```sh
npm run build
npm start
```

The Node server serves the built application and WebSocket endpoint on the same origin. The `/health` endpoint reports process availability and the number of active rooms.

## Deploy on Vercel

The root `vercel.json` sets the output directory to `dist`. Import this repository into Vercel with the Other framework preset and deploy using `npm run build`.

The app defaults to the same-origin `/api/signal` WebSocket function on Vercel. Fluid compute is enabled in `vercel.json`. No `MEETING_SIGNAL_URL` is required for this mode.

Vercel may run connections on different function instances. Rooms are held in memory per instance, so participants on different instances cannot see each other. Connections also close at the function duration limit. The client attempts to rejoin after a disconnect. For reliable multi-user rooms, use a shared signaling service.

One option is to deploy `npm start` to a persistent Node web service. The included `render.yaml` provides a Render web service definition with health endpoint `/health`. Set the Vercel build environment variable `MEETING_SIGNAL_URL` to that service's actual public WebSocket URL, such as `wss://vertex-meet-signaling.onrender.com/signal`, and redeploy to use it. Local development continues to use `/signal`.

## Meeting features

### Host and invite students

1. Select **Host** in Meeting studio, enter your name, and choose **Start meeting**.
2. In **Invite students**, select **Copy link** and share it with each student.
3. Students open the link, enter their names, and select **Join meeting**. They can also select **Join** and enter the meeting code.
4. Open **People** to see everyone who has joined.

The room supports up to 12 participants including the host. The first participant is labeled Host. If they leave, the next participant becomes Host. This label identifies the meeting organizer and grants no moderation permissions.

- Toggle microphone and camera from the lobby or meeting controls.
- Share a screen or window. Sharing temporarily replaces the outgoing camera video.
- View participants and their device status in the People tab.
- Exchange room messages in the Chat tab. Recent messages remain available while the room exists.
- Record a local composite of currently visible videos and available audio. A recording indicator is shown to participants. Stop recording or leave to download the file. Inform participants before recording.

### Using audio and video

The host and each student turn on their microphone and camera using the meeting controls. If the browser blocks incoming sound, select **Enable audio** on the participant tile. Check the browser and operating system device permissions if capture fails. Screen sharing uses the browser's screen picker and replaces the presenter's camera video until sharing stops.

For participants on different networks, a TURN relay may be needed. The build accepts an optional `MEETING_ICE_SERVERS` JSON array of WebRTC ICE server entries, including the relay URL and its issued credentials. These values are included in the browser bundle. Redeploy after changing them.

The client retries interrupted media connections with ICE restarts. If the connection still fails, verify that all participants see each other in **People**, and that the deployment uses a shared signaling server. Vercel's in-memory function instances can split a room. The persistent Node service described above keeps room membership in one process. A TURN relay is still needed for networks that cannot establish a direct media path.

When direct media retries fail, supported browsers can also send compressed audio and video through the meeting's WebSocket connection. The tile shows **Server relay** while this fallback is active. This uses additional server bandwidth and has higher latency. It requires compatible MediaRecorder and MediaSource formats on both devices. A persistent shared signaling service is still required for participants to exchange relayed media.

Select **Use server relay** during a meeting to switch immediately, without waiting for direct connection retries.

## Architecture

- `src/main.jsx` contains the responsive lobby and meeting interface.
- `src/useMeeting.js` manages media devices, WebRTC peer connections, and signaling.
- `src/recording.js` composites video on a canvas and mixes available audio for MediaRecorder.
- `server/index.js` handles room membership, chat, presence, and signaling over WebSockets.
- `scripts/` builds the frontend and runs the development watcher.
- `test/meeting.test.js` exercises two-client room communication.

Run `npm test` to execute the automated integration test.

## Deployment and limitations

This implementation is a working small-room prototype. It does not provide production authentication or meeting access controls. Room codes identify rooms and should not be treated as credentials. The server stores room state in memory and loses it on restart. The current limit is 12 participants per room.

WebRTC uses a peer-to-peer mesh, so each participant sends media to other participants. Bandwidth and CPU requirements grow with room size. The default configuration includes STUN only. Set `MEETING_ICE_SERVERS` to include a TURN relay when needed. Larger deployments need a media server architecture and shared room state.

Camera, microphone, and screen capture require a browser-supported secure context. Localhost is supported for development. Remote access requires an HTTPS deployment. Browser support and recording formats vary. Recording uses the streams present when recording starts, and is saved on the recording participant's device.

Automated tests cover signaling and chat. Real-device media, recording, and cross-network connectivity still require testing in the intended deployment environment.
"# OnlineMeetingPro" 
