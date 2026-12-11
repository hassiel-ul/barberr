# Barbería El Corte · v4

Sistema de reservas con backend real: la agenda vive en el servidor (Netlify Functions + Netlify Blobs),
así que lo que reserva un cliente lo ve el barbero al instante y **dos personas no pueden tomar la misma hora**.

## Qué incluye

**Clientes (página pública)**
- Reserva en 5 pasos: servicio(s) → barbero → fecha y hora → datos → confirmar.
- Varios servicios a la vez (precio y duración se suman), "Próximo disponible", horas agrupadas, conteo de horarios libres por día.
- Pantalla de confirmación con código, **Añadir al calendario (.ics)**, WhatsApp y enlace personal.
- **Enlace para cambiar o cancelar** (hasta X horas antes, configurable), "Mis próximas citas", "Repetir mi última cita".
- **Lista de espera** cuando un día está lleno.

**Equipo (`/admin`)**
- Agenda del día por barbero, reservas con filtros/búsqueda, crear citas manuales, mover, confirmar, completar, "no llegó", cancelar.
- Horarios por barbero y día, almuerzo, vacaciones, feriados, bloqueos por rango de horas.
- Servicios, equipo (con foto), clientes (notas, visitas, no-shows), recordatorios por WhatsApp de un toque, lista de espera, reportes, exportar CSV, QR para imprimir.
- Cada barbero entra con su propio PIN y ve **solo su agenda**.
- Aviso con sonido cuando entra una reserva nueva (el panel consulta cada 30 s), y aviso opcional a Telegram.

**Seguridad**: contraseñas verificadas en el servidor, límite de intentos de login, textos escapados contra XSS,
campo trampa + tiempo mínimo + límite por IP contra bots, máximo de citas activas por teléfono, cabeceras CSP.

## Publicar (importante)

El arrastrar-y-soltar de Netlify **no instala dependencias ni garantiza las funciones**. Usa una de estas dos vías:

**Opción A – GitHub (recomendada):** sube esta carpeta a un repositorio → en Netlify: *Add new site → Import from Git*.
No cambies nada en Build settings (lo lee `netlify.toml`).

**Opción B – CLI:** `npm i -g netlify-cli` → `netlify deploy --prod` dentro de esta carpeta.

### Variables de entorno (Site configuration → Environment variables)

| Variable | Obligatoria | Para qué |
|---|---|---|
| `ADMIN_PASSWORD` | **Sí** | Contraseña del administrador. Usa una larga y única. |
| `SESSION_SECRET` | Recomendada | Cadena aleatoria larga para firmar sesiones. |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | No | Avisos de nuevas reservas/cancelaciones al celular del dueño. |

Después de crearlas, haz un nuevo deploy. Entra a `https://tu-sitio/admin/` como **Administrador**.

### Primer día
1. **Ajustes**: nombre, WhatsApp (con 1809…), dirección, Instagram, mapa.
2. **Horarios**: revisa días y horas de cada barbero (por defecto lun–sáb 9:00–17:30, almuerzo 12:30–13:00, domingo cerrado) y añade feriados.
3. **Servicios** y **Equipo**: precios reales, fotos propias, PIN para cada barbero.
4. **Ajustes → QR**: imprímelo.

## Probar localmente
```
npm install
npm test            # 50 pruebas del backend (usa una base simulada)
npx netlify dev     # sitio completo en http://localhost:8888
```

## Límites que conviene conocer
- **Recordatorios automáticos por WhatsApp** requieren WhatsApp Business API (de pago). Aquí el panel prepara el mensaje y lo envías con un toque.
- **Pagos/depósitos en línea** no están integrados (Azul/CardNet requieren contrato). Puedes mostrar instrucciones de transferencia en Ajustes y marcar "seña recibida" en cada cita.
- Netlify Blobs es ideal para una barbería (cientos de citas al mes). Si algún día manejas miles de citas diarias, conviene migrar a una base SQL.
- Cambiar el intervalo de horarios o activar "bloquear por duración" no mueve citas ya reservadas.
- La hora siempre se calcula en **hora de República Dominicana (UTC-4)**, sin importar el reloj del celular del cliente.
- La imagen del hero y las fotos de ejemplo vienen de Unsplash; sube las tuyas desde el panel.
