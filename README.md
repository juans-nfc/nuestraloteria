# Nuestra lotería

Live lotería for friends: phones as tablas, a TV as the caller, chat, winners, game history and points. Spanish or English per player.

## Install

```bash
git clone https://github.com/juans-nfc/nuestraloteria && cd nuestraloteria
cp .env.example .env      # set ACCESS_CODE, and HOST_PORT if 5070 is taken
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
| `/` | Sign in, create or join a room, points, history |
| `/j/CODE` | Invitation link |
| `/tv` or `/tv/CODE` | TV screen, no sign-in. Can start, pause, skip ahead and replay |
| `/tablas.pdf` | 20 printable tablas |

## Points

| | |
|---|---|
| Playing | 1 |
| Winning: line / corners or center / any of those / full card | 5 / 4 / 3 / 10 |
| Each other player, for the winner | 1 |
| Calling ¡Lotería! without having it | -1, at most -3 per game |

Ties share the win: anyone who completed has 4 seconds to call it too. Games played alone are practice and are not saved. The host can delete a game they ran. The values are at the top of `public/game.js`.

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
