# Ronda MD

Ronda MD es una libreta de trabajo para el internado médico. Durante el pase se escribe en Telegram, por ejemplo, «C1 reclamar hemograma, IC infecto». Después se revisa qué quedó pendiente, de quién es cada encargo y qué dijo el especialista. La ficha conserva el contexto para presentar al paciente y preparar solicitudes con fuentes.

**La prueba de utilidad es superar a la hoja doblada en el bolsillo.** El interno debe poder capturar, consultar y retomar el trabajo con una mano, aunque el resto del servicio siga usando papel. El equipo tratante toma las decisiones clínicas. Ronda MD organiza información y propone borradores para revisión humana.

> **Antes de trabajar** consultá [Estado y próxima decisión](docs/ESTADO.md). Desde el 18 de diciembre de 2026, `main` contiene la versión en producción (v0.7.1) y no quedan PR de producto abiertos.

## Recorrido de un pase

| Momento | En Telegram | Qué comprobar |
|---|---|---|
| Preparar el censo | `/nuevo ABC 5`, `/pacientes`, `/paciente 5` | El ingreso correcto, incluso si cambió de cama. |
| Capturar sin interrumpir | `/pase`, mensajes breves, `/bandeja` | La nota original quedó guardada. |
| Ordenar lo anotado | `/procesar` y revisión del borrador | Confirmar, corregir o descartar cada propuesta. Resolver dudas de identidad mediante `/vincular` cuando corresponda. |
| Organizar la jornada | `/ronda`, `/pendientes` y `/espera` | Plazos, gestiones en espera, tareas arrastradas y sin vincular. |
| Recuperar contexto | `/ronda 1`, `/ic 1`, `/redactar ABC ecocardiograma` | Ingreso, fuentes y motivo. La experiencia depende de la versión y de si la Mini App está habilitada. |
| Cerrar el día | `/cerrar` y `/ayuda` | Revisar qué sigue abierto. Cerrar la jornada y dar de alta a un paciente son operaciones distintas. |
| Cerrar la rotación | `/rotacion` | Exportar primero (Markdown y JSON); después borrar todo, con confirmación. |

La Mini App amplía el chat con jornada, fichas y preparación de interconsultas. Ambas superficies leen y escriben en la misma base. La cronología de evolución ya permite registrar hechos. Generar una evolución diaria lista para revisar sigue siendo trabajo futuro.

## Memoria del proyecto

| Para responder | Leer |
|---|---|
| ¿Qué problema resolvemos y cómo es la jornada real? | [Visión y flujo hospitalario](docs/VISION.md) |
| ¿Qué está integrado, qué se informó como desplegado y qué sigue? | [Estado](docs/ESTADO.md) y [registro de versiones](docs/VERSIONES.md) |
| ¿Qué decisiones siguen vigentes y cuáles cambiaron? | [Decisiones de producto](docs/DECISIONES.md) |
| ¿Dónde se guarda cada dato y qué código tocar? | [Arquitectura](docs/ARQUITECTURA.md) |
| ¿Cómo se comprueba que un cambio mejora el pase? | [Pruebas de aceptación](docs/ACEPTACION.md) |
| ¿Cómo colaboran Astra y Claude? | [Reglas comunes](AGENTS.md) y [plan de colaboración](docs/COLABORACION.md) |

## Desarrollo local

Usá Node.js 24 y el archivo de bloqueo del repositorio.

```sh
npm ci
npm run typecheck
npm test
```

Las pruebas locales usan datos ficticios. Para entender el recorrido sin tocar servicios externos, consultá la [jornada simulada](docs/demo/jornada-v0.6.md) y los [seis casos ficticios de Medicina Interna](docs/demo/medicina-interna.md). Los comandos remotos de los documentos históricos requieren una decisión independiente.

El repositorio es público. Usá únicamente casos inventados en ejemplos, pruebas, capturas y trazas publicadas. Mantené fuera del repositorio secretos, conversaciones privadas, expedientes e información identificable.

### Operación separada del desarrollo local

El bot corre en Cloudflare Workers con D1, Queues y Workers AI. El token de Telegram se configura como secreto (`npx wrangler secret put TELEGRAM_BOT_TOKEN`). Con autorización específica, `npm run migrate` aplica las migraciones **remotas** y `npm run deploy` publica el Worker. Para la configuración inicial del webhook revisá la ruta `/telegram/setup` en [src/index.ts](src/index.ts) y sus requisitos. Ninguna de estas operaciones forma parte de las pruebas locales.

El código del Worker se recuperó del mapa de fuentes del despliegue del 30 de noviembre de 2026. Las migraciones iniciales se reconstruyeron a partir del esquema existente. El [PR #2](https://github.com/carlosmvks1/internado/pull/2) documenta la recuperación.
