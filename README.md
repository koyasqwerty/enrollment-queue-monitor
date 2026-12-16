# Enrollment Queue (College of Engineering, UC)

Live queue caller for 4 lines (Encoding, Advising, Report to the Dean, Talk to Program Chair), Day 1 to 5, numbers 001 to 180.

Pages (all on one address):
- `/`  or `#queue`  : students see what is being served + "Check my number"
- `#board`          : big display for a TV or projector
- `#staff`          : staff controls (asks for the staff PIN)

## Deploy on Render (free, public address)
1. Make a free GitHub account, create a new repository, and upload everything in this folder.
2. Make a free account at render.com, click New > Web Service, and connect that repository.
3. Settings: Runtime = Node, Build Command = (leave empty or `echo ok`), Start Command = `node server.js`, Instance Type = Free.
4. Under Environment, add `STAFF_PIN` = a PIN only your staff know.
5. Click Deploy. Render gives you an address like `https://enrollment-queue.onrender.com`.

## Enrollment-day tips
- Free hosting goes to sleep after about 15 minutes with no visitors and can reset the counts when it wakes. Open the site 10 to 15 minutes before enrollment, and keep the Board open on a screen so it stays awake.
- Staff sign in at `yourSite/#staff` with the PIN, pick the day, and tap Next.
- To run it on a laptop instead: install Node 18+, run `STAFF_PIN=1234 node server.js`, and open `http://<laptop-ip>:3000` on the same WiFi.
