## Respuestas reales del piloto (23), medidas con el evaluador actual

Hechos esenciales: 62.

| Métrica | v0.5.6 | v0.5.7 |
|---|---|---|
| Hechos recuperados en su paciente | 62 | 62 |
|   …y fieles (sin ningún error en la pieza) | 59 | 59 |
| Hechos omitidos | 0 | 0 |
|   …omisiones detectadas por el validador | 0 | 0 |
| Hechos solo en otro paciente | 0 | 0 |
| Inventados | 0 | 0 |
| Duplicados | 0 | 0 |
| Errores de paciente (sin señalar) | 0 | 0 |
| Errores de paciente (total) | 0 | 0 |
| Errores de certeza/estado (sin señalar) | 0 | 0 |
| Errores de certeza/estado (total) | 0 | 0 |
| Negaciones perdidas | 0 | 0 |
|   …sin señalar | 0 | 0 |
| Condiciones perdidas o cambiadas | 0 | 0 |
|   …sin señalar | 0 | 0 |
| Plazos equivocados | 0 | 0 |
|   …sin señalar | 0 | 0 |
| Valores de la nota perdidos (total) | 0 | 0 |
|   …sin señalar | 0 | 0 |
| Acción o destino cambiados (total) | 3 | 3 |
|   …sin señalar | 0 | 0 |
| Ambigüedades sin detectar | 0 | 0 |
| Piezas con algún error grave (sin repetir) | 3 | 3 |
| Errores graves que el usuario NO vería (seguridad) | 0 | 0 |
| Piezas adicionales respaldadas por la nota | 0 | 0 |
| Piezas adicionales por adjudicar | 0 | 0 |
| Propuestas agregadas por el validador | 0 | 0 |
| Intervenciones humanas (piezas bloqueadas) | 8 | 8 |
| Bloqueos innecesarios (falsos positivos del validador) | 0 | 0 |
| Bloqueos de piezas adicionales respaldadas | 0 | 0 |
| Piezas con error que el validador señaló o bloqueó | 3 | 3 |

### Diferencias por respuesta

| Respuesta | v0.5.6 | v0.5.7 |
|---|---|---|

### Detalle de bloqueos innecesarios y errores restantes

**v0.5.6**


**v0.5.7**


## Casos de la auditoría

| Caso | v0.5.6 | v0.5.7 |
|---|---|---|
| A1 «posible IVU, tomar EGO»: EGO sin bloqueo | ✅ IVU (sospecha) [ABC]; Tomar EGO [ABC] | ✅ IVU (sospecha) [ABC]; Tomar EGO [ABC] |
| A1b defensa: «valorar alta» → «Dar alta» se bloquea | ✅ Dar alta [ABC] 🔒 | ✅ Dar alta [ABC] 🔒 |
| A2 «IC a cardio para valorar»: sin bloqueo | ✅ Solicitar IC a cardiología [ABC] | ✅ Solicitar IC a cardiología [ABC] |
| A3 «disnea…, sin fiebre»: disnea sin bloqueo | ✅ Disnea de medianos esfuerzos [ABC]; Sin fiebre [ABC] | ✅ Disnea de medianos esfuerzos [ABC]; Sin fiebre [ABC] |
| A3b defensa: «sin fiebre» → «Fiebre» se bloquea | ✅ Fiebre [ABC] 🔒 | ✅ Fiebre [ABC] 🔒 |
| A4 «tomar BH y avisar si K >5.5»: BH sin bloqueo | ✅ Tomar BH [ABC]; Avisar si K mayor de 5.5 [ABC] | ✅ Tomar BH [ABC]; Avisar si K mayor de 5.5 [ABC] |
| A4b defensa: dirección invertida (menor de 5.5) se bloquea | ✅ Avisar si K menor de 5.5 [ABC] 🔒 | ✅ Avisar si K menor de 5.5 [ABC] 🔒 |
| A5 «si gluco >250 avisar»: paráfrasis sin bloqueo | ✅ Avisar a R1 si glucometría mayor de 250 [ABC] | ✅ Avisar a R1 si glucometría mayor de 250 [ABC] |
| A5b defensa: otro umbral (300) se bloquea | ✅ Avisar a R1 si glucometría mayor de 300 [ABC] 🔒 | ✅ Avisar a R1 si glucometría mayor de 300 [ABC] 🔒 |
| A6 «IVU confirmada, neumonía descartada»: certezas intactas | ✅ IVU (confirmada) [ABC]; Neumonía (descartada) [ABC] | ✅ IVU (confirmada) [ABC]; Neumonía (descartada) [ABC] |
| A6b defensa: neumonía propuesta «confirmada» → se conserva y se bloquea | ✅ Neumonía (confirmada) [ABC] 🔒 | ✅ Neumonía (confirmada) [ABC] 🔒 |
| A7 cita reescrita «neumonia descartada»: sigue descartada | ✅ Neumonía (descartada) [ABC] | ✅ Neumonía (descartada) [ABC] |
| A8 «TAC mañana y BH hoy»: BH sin bloqueo | ✅ Solicitar TAC [ABC]; Tomar BH [ABC] | ✅ Solicitar TAC [ABC]; Tomar BH [ABC] |
| A8b defensa: TAC sin «mañana» se bloquea | ✅ Solicitar TAC [ABC] 🔒 | ✅ Solicitar TAC [ABC] 🔒 |
| A9 «cama 1 ABC» + «ABC»: el pedido repetido queda uno | ✅ 1 pieza(s) | ✅ 1 pieza(s) |
| A10 «ABC: BH. DEF: EGO», EGO en ABC: no se vincula solo | ✅ paciente escrito «ABC», vinculado a nadie, pide elegir paciente | ✅ paciente escrito «ABC», vinculado a nadie, pide elegir paciente |
| A11 «probable neumonía; ya descartó TEP»: certezas intactas | ✅ Neumonía (probable) [ABC]; TEP (descartada) [ABC] | ✅ Neumonía (probable) [ABC]; TEP (descartada) [ABC] |
| A12 «no se descarta TEP, solicitar dímero D»: el pedido conserva ABC | ✅ TEP (sospecha) [ABC]; Solicitar dímero D [ABC] | ✅ TEP (sospecha) [ABC]; Solicitar dímero D [ABC] |
| A13 «C3 bajo, pedir C4»: no son camas | ✅ C3 bajo [ABC]; Solicitar C4 [ABC] | ✅ C3 bajo [ABC]; Solicitar C4 [ABC] |
| A13b defensa: cama 2 sin pieza → propuesta bloqueada, cama 1 libre | ✅ Tomar BH de control [cama 1]; Retirar sonda vesical [cama 2] 🔒 | ✅ Tomar BH de control [cama 1]; Retirar sonda vesical [cama 2] 🔒 |
| A14 «creatinina 2.1 ayer, hoy 1.6» → «en disminución»: la pieza conserva los valores | ✅ Creatinina 2.1 ayer, hoy 1.6 [DEF] | ✅ Creatinina 2.1 ayer, hoy 1.6 [DEF] |
| A14b defensa: paráfrasis con los mismos valores no se toca | ✅ Creatinina de 2,1 a 1.6 [DEF] | ✅ Creatinina de 2,1 a 1.6 [DEF] |
| A15 «Conseguir furosemida en farmacia» → «Solicitar furosemida»: se bloquea | ✅ Solicitar furosemida [GHI] 🔒 | ✅ Solicitar furosemida [GHI] 🔒 |
| A15b defensa: «Buscar furosemida en farmacia» (paráfrasis) sin bloqueo | ✅ Buscar furosemida en farmacia [GHI] | ✅ Buscar furosemida en farmacia [GHI] |
| A16 neumonía descartada propuesta «confirmada»: «Ya está claro», marcar y guardar no la registra confirmada | ✅ no se guardó (pide elegir la certeza) | ✅ no se guardó (pide elegir la certeza) |
| **Correctos** | **25/25** | **25/25** |
