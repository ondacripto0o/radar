# Radar

Mi app personal de gráficos de cripto: dibujos sin límite, posiciones con check-in, cartera, watchlist y noticias.
Funciona en el móvil y en el ordenador, también sin conexión. Coste cero.

- **Cómo publicarla e instalarla:** [GUIA.md](GUIA.md)
- **Datos:** se guardan en este navegador y se sincronizan con un repo privado (`radar-data`) mediante un token que solo vive en cada dispositivo. Este repo no contiene ningún dato ni secreto.
- **Precios:** APIs públicas de Binance, Coinbase, Gate.io, GeckoTerminal y CoinGecko.
- **Gráficos:** [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/) (Apache 2.0).
- **Pruebas de la fusión entre dispositivos:** `node --test tests/`
- **`data-repo/`:** los archivos de la Action de noticias que la app instala en `radar-data`.
