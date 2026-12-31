# Divisor de rutas

Página para dividir las rutas de SpeedX POS por código postal desde el teléfono.

Se abre en: https://speedx0102.github.io/divisor/

Necesita la función de Supabase `divisor-rutas` (ver GUIA.txt en el zip). Esta página no guarda contraseñas.

## AFLEX Cajas (`cajas/`)

Dice qué cajas sortear para las rutas elegidas, de un día o de un rango de hasta 31 días. Se abre en: https://speedx0102.github.io/divisor/cajas/

Usa el Worker de Cloudflare `aflex-cajas` (solo lectura; el código está en `cajas/conexion-worker.js`). No guarda contraseñas.

## AFLEX Escáner (`escaner/`)

Para el celular: escanea con la cámara, mete el paquete a Left on dock y dice su código postal. Se abre en: https://speedx0102.github.io/divisor/escaner/

Usa el Worker de Cloudflare `aflex-escaner` (el código está en `escaner/conexion-worker.js`). No guarda contraseñas.
