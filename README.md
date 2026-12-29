# Nuestra lotería

Live lotería for friends: phones as tablas, a TV as the caller, winners, game history and points. Spanish or English: each player picks for the home screen, and in a game everyone gets the organizer's language and caller.

## Install

```bash
git clone https://github.com/juans-nfc/nuestraloteria && cd nuestraloteria
cp .env.example .env      # only needed to change HOST_PORT, if 5070 is taken
docker compose up -d --build
curl http://127.0.0.1:5070/health   # ok
```

The container listens on 127.0.0.1 only, so Apache has to sit in front of it.

## Apache

`deploy/nuestraloteria.com.conf` is the site file, including the WebSocket part that live updates need. Point DNS for `nuestraloteria.com` and `www` at the server first.

```bash
sudo cp deploy/nuestraloteria.com.conf /etc/apache2/sites-available/
sudo a2enmod proxy proxy_http proxy_wstunnel rewrite ssl
sudo a2ensite nuestraloteria.com
sudo apache2ctl configtest && sudo systemctl reload apache2
sudo certbot --apache --redirect -d nuestraloteria.com -d www.nuestraloteria.com
```

If you change `HOST_PORT`, change 5070 in the site file too.

It needs its own hostname. It does not run under a path such as `/loteria`.

## Pages

| Address | Use |
|---|---|
| `/` | Sign in, start or join a game. Shows your wins and games played, like (3/12) |
| `/j/CODE` | Invitation link |
| `/tv` or `/tv/CODE` | TV screen, no sign-in. Can start, pause, skip ahead, shuffle and replay |
| `/tablas.pdf` | 20 printable tablas |

## Points

| | |
|---|---|
| Playing | 1 |
| Winning: line / corners or center / any of those / full card | 5 / 4 / 3 / 10 |
| Each other player, for the winner | 1 |
| Calling ¡Lotería! without having it | -1, at most -3 per game |

There is one winner: every tabla in a room is different, the deck is dealt so the first tabla to complete is the only one that completes with that card, and the first valid call wins. Nobody new can sit down once a game starts: they watch and join the next round. Printed tablas (1 to 20) are not part of that check. Games played alone are practice and are not saved. The TV shows this month's ranking after each game, only for the people in that room. The values are at the top of `public/game.js`.

## Caller's voice

The cards are called with recordings made by Edge TTS: Jorge and Dalia in Spanish, Guy and Jenny in English. Make them once, with the app running:

```bash
docker compose run --rm voces
```

They are kept in the data volume, so updates don't lose them. Run it again after changing a card's name or riddle, or if some failed: it only makes what is missing. Names and verses are separate recordings, so the host can choose which one comes first. Without recordings the app uses each device's own voice, which also says the winner's name. Edge TTS is an unofficial way to use Microsoft's service and may stop working; recordings already made keep playing.

## Update

```bash
git pull && docker compose up -d --build
```

Players, points and history stay in the data volume.

## Data

Everything is in one SQLite file in the `loteria-data` volume. To back it up:

```bash
docker compose stop && docker cp loteria:/data ./backup && docker compose start
```

Rooms survive a restart (a running game comes back paused) and expire after 12 idle hours.

There is no PIN recovery screen. To clear a forgotten PIN so the next sign-in with that name sets a new one:

```bash
docker exec loteria node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/data/loteria.db').prepare('UPDATE players SET pin=NULL WHERE name=?').run(process.argv[1])" "Juan"
```

## Tests

`npm install && npm test` (Node 22.13 or newer)
