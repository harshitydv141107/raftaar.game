RAFTAAR — THE RACING GAME

Extract the entire folder before opening the game. Use a browser with WebGL 2.

KEYBOARD
Open index.html in Chrome. Pick a lap count, car, weather and graphics preset
(Auto Detect, Low, Medium, High or Ultra, also available from Pause). On Connect
phone, press Start race to play with the keyboard. The game accelerates
automatically. Steer with A / D or the left and right arrows. Hold S or down
to brake. Collect five cyan bottles, then press Space or up for boost. Escape
pauses. Race against four opponents. Replay keeps the same configuration.

GRAPHICS
Medium is the default. Auto Detect tests a moving pack and saves its choice.
Keep the tab visible until testing finishes. Apply Settings saves manual edits.
Adaptive Graphics temporarily trades quality for speed during the race.
See PERFORMANCE.md in the repository for tests and deployment details.

PHONE ON THE SAME WI-FI
On Mac, run Start-Mac.command with Python 3 installed. Alternatively, open
Terminal in this folder and run python3 server.py. On Windows use py server.py.
Open the printed 127.0.0.1 address on the computer. Pick laps, car and weather.
Scan the QR code with your phone camera. Wait for Phone connected, then start.
Use the left and right buttons, Brake, Boost and Pause. Keep the phone page visible.
If the link drops, reconnect and tap Resume or use the keyboard.
If you cannot scan, open the phone URL printed by the server. Both devices must
be able to reach each other on Wi-Fi. Ctrl+C in Terminal stops the server.

TILT OVER HTTPS
For local Wi-Fi tilt controls, run python3 server.py --https (Windows:
py server.py --https) with OpenSSL installed, and accept the self-signed
certificate warning on both computer and phone.

Alternatively, serve the game through static HTTPS hosting. Preserve the folder
structure and include index.html, phone.html, css/, js/, vendor/ and assets/
(including assets/trees.js and assets/cars/c0.js through c4.js). The
glb_original folder contains the source assets and is unnecessary for hosting.
Open the HTTPS page on the computer, then scan the QR code. Alternatively,
open phone.html on that site and enter the four-digit code. The HTTPS version
loads PeerJS from jsDelivr and uses PeerJS signaling. Both devices need internet
and a network that allows WebRTC.
Tap Enable tilt and allow motion access. Hold your phone at a slight angle
and tap Recenter. Tilt left or right to steer, tip forward to boost.
You can always use the touch buttons if sensors are unavailable.

The in-game cars use the supplied assets/cars/c0–c4 assets. Wings of Freedom
uses its lighter racing model. All five original GLB files are in glb_original.
