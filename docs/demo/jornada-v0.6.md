# Demostración · una jornada con /ronda (v0.6)

Salida real del código (`scripts/demo-ronda.ts`) con Telegram y la base simulados. La IA está
**simulada**: `/procesar` recibe una respuesta fija, sin llamadas al modelo ni costo. Seis pacientes
ficticios. Lunes 15-02-2027, hora de Honduras. Los botones se muestran como `[texto]`.

### 06:30 · Abrir la jornada

```text
Pase iniciado 06:30. Anotá libremente; respondo solo con 👍.
```

### 06:30 · Ingresar al primer paciente (/nuevo ABC 1)

```text
🆕 ABC ingresado en cama 1. Completá la ficha con los botones.

🛏 ABC · cama 1 · ingreso activo
Ingreso 1 de 1 · abierto en Ronda MD 15/02
Servicio: — · Sala: —
Sexo: — · Edad: —
Peso: — · SC: —
Fecha de ingreso: —

Diagnósticos:
—

Antecedentes: —

📚 Registro: 0 clínico · 0 impresión · 0 motivo · 0 indicación · 0 resultado
📋 0 pendiente(s) abierto(s) · 0 hecho(s)

[📝 Anotar] [🛏 Cambiar cama]
[Sexo:] [F] [M]
[Edad] [Peso] [SC]
[Servicio] [Sala] [F. ingreso]
[🩺 Diagnósticos] [Antecedentes] [Siglas]
[📚 Registro]
[🏁 Egresar] [⬅ Pacientes]
```

_(Los otros cinco ingresos, /nuevo DEF 2 … /nuevo PQR 6, muestran la misma ficha.)_

### 06:30 · /ronda antes del pase: pacientes sin pendientes

```text
🩺 Ronda · 06:30
🛏 6 pacientes activos · 0 con pendientes
📌 0 pendientes

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
Ninguna tarea tiene hora límite para hoy.
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
Ningún paciente tiene pendientes.
Sin pendientes: cama 1 ABC, cama 2 DEF, cama 3 GHI, cama 4 JKL, cama 5 MNO, cama 6 PQR

⏸ EN ESPERA DE RESPUESTA
Nada en espera.

📋 GENERALES (sin paciente)
Ninguna.

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c3 GHI]
[🛏 c4 JKL] [🛏 c5 MNO] [🛏 c6 PQR]
[📋 Tablero] [🔄 Actualizar]
```

### 07:32 · Notas del pase (cada una recibe 👍; no hay respuesta en texto)

### 07:45 · /procesar

```text
⏳ Procesando 7 nota(s). Lo que anotes mientras tanto queda para el próximo /procesar.
```

### 07:45 · Borrador (IA simulada)

```text
📋 Entendí 16 pieza(s) de tus notas: 6 para el registro del paciente y 10 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

ABC → ABC · cama 1
 1. 🩺 Afebril
      «afebril»
 2. Tomar hemocultivo #2 — 🕐 antes de las 10:00
      «Tomar hemocultivo #2 antes de las 10»
 3. Reclamar Rx de tórax en radiología
      «Reclamar Rx de tórax en radiología»
DEF → DEF · cama 2
 4. 🧪 Creatinina 2.1 ayer, hoy 1.6
      «creatinina 2.1 ayer, hoy 1.6»
 5. Solicitar USG renal
      «Pedir USG renal»
 6. Solicitar IC a nefrología
      «IC a nefrología»
GHI → GHI · cama 3
 7. 💊 Furosemida 40 mg IV c/12h
      «furosemida 40 mg IV c/12h»
 8. Conseguir furosemida en farmacia — 🕐 antes de las 09:00
      «Conseguir furosemida en farmacia antes de las 9»
JKL → JKL · cama 4
 9. 💭 Sospecha (Dr): IVU
      «posible IVU»
 10. Tomar EGO
      «tomar EGO»
 11. Tomar urocultivo
      «urocultivo»
MNO → MNO · cama 5
 12. 🩺 Estable
      «estable»
 13. Llevar resumen de egreso a archivo
      «Llevar resumen de egreso a archivo»
PQR → PQR · cama 6
 ⚠️ 14. 💊 Glucometría c/6h
      «glucometría c/6h»
      ⛔ Contradicción (texto): «Glucometría c/6h» no conserva los valores de la nota (>250); la frase citada no permite restaurarlos sin ambigüedad. Según la nota: «Glucometría c/6h, avisar a R1 si glucometría mayor de 250».
 15. Avisar a R1 si glucometría mayor de 250
      «avisar a R1 si glucometría mayor de 250»
Sin paciente
 ⚠️ 16. Preparar caso clínico para la sesión — 🕐 antes de las 14:00
      «Preparar caso clínico para la sesión de las 14:00»
      ⚠️ ¿De qué paciente es? La nota no dice de qué paciente es. Elegilo (🛏 Paciente) o, si no es de un paciente, «📋 Tarea general».

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se guardan.

[1] [2] [3] [4] [5]
[6] [7] [8] [9] [10]
[11] [12] [13] [14 ⚠️] [15]
[16 ⚠️]
[✏️ Corregir] [➕ Guardar 14]
```

```text
📋 Entendí 16 pieza(s) de tus notas: 6 para el registro del paciente y 10 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

ABC → ABC · cama 1
 1. 🩺 Afebril
      «afebril»
 2. Tomar hemocultivo #2 — 🕐 antes de las 10:00
      «Tomar hemocultivo #2 antes de las 10»
 3. Reclamar Rx de tórax en radiología
      «Reclamar Rx de tórax en radiología»
DEF → DEF · cama 2
 4. 🧪 Creatinina 2.1 ayer, hoy 1.6
      «creatinina 2.1 ayer, hoy 1.6»
 5. Solicitar USG renal
      «Pedir USG renal»
 6. Solicitar IC a nefrología
      «IC a nefrología»
GHI → GHI · cama 3
 7. 💊 Furosemida 40 mg IV c/12h
      «furosemida 40 mg IV c/12h»
 8. Conseguir furosemida en farmacia — 🕐 antes de las 09:00
      «Conseguir furosemida en farmacia antes de las 9»
JKL → JKL · cama 4
 9. 💭 Sospecha (Dr): IVU
      «posible IVU»
 10. Tomar EGO
      «tomar EGO»
 11. Tomar urocultivo
      «urocultivo»
MNO → MNO · cama 5
 12. 🩺 Estable
      «estable»
 13. Llevar resumen de egreso a archivo
      «Llevar resumen de egreso a archivo»
PQR → PQR · cama 6
 ⚠️ 14. 💊 Glucometría c/6h
      «glucometría c/6h»
      ⛔ Contradicción (texto): «Glucometría c/6h» no conserva los valores de la nota (>250); la frase citada no permite restaurarlos sin ambigüedad. Según la nota: «Glucometría c/6h, avisar a R1 si glucometría mayor de 250».
 15. Avisar a R1 si glucometría mayor de 250
      «avisar a R1 si glucometría mayor de 250»
Sin paciente
 ⚠️ 16. Preparar caso clínico para la sesión — 🕐 antes de las 14:00
      «Preparar caso clínico para la sesión de las 14:00»
      ⚠️ ¿De qué paciente es? La nota no dice de qué paciente es. Elegilo (🛏 Paciente) o, si no es de un paciente, «📋 Tarea general».

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se guardan.

[1] [2] [3] [4] [5]
[6] [7] [8] [9] [10]
[11] [12] [13] [14 ⚠️] [15]
[16 ⚠️]
[✏️ Corregir] [➕ Guardar 14]
```

### 07:45 · La tarea sin paciente: elegir de quién es

```text
🛏 ¿De qué paciente es?
Elegí el ingreso; no lo asigno por mi cuenta.

[ABC · cama 1]
[DEF · cama 2]
[GHI · cama 3]
[JKL · cama 4]
[MNO · cama 5]
[PQR · cama 6]
[📋 Tarea general (sin paciente)]
[⬅ Volver]
```

### 07:45 · 📋 Tarea general (la marca el usuario)

```text
✏️ Editando
Preparar caso clínico para la sesión
Académico · Pendiente · 🕐 antes de las 14:00
🛏 sin paciente
📝 «Preparar caso clínico para la sesión de las 14:00»

Tocá un campo para cambiarlo.

[✏️ Texto] [🛏 Paciente] [🕐 Plazo]
[🩺 Clínico] [💭 Impresión] [🎯 Motivo]
[💊 Indicación] [🧪 Resultado] [• 📋 Encargo]
[• Pendiente] [En espera] [Hecha]
[🚫 No guardar] [⬅ Listo]
```

### 07:45 · ⬅ Listo: de vuelta al borrador

```text
Preparar caso clínico para la sesión
Académico · Pendiente · 🕐 antes de las 14:00
📝 «Preparar caso clínico para la sesión de las 14:00»

[✓ Confirmar] [✏️ Editar] [✗ Descartar]
```

```text
📋 Entendí 16 pieza(s) de tus notas: 6 para el registro del paciente y 10 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

ABC → ABC · cama 1
 1. 🩺 Afebril
      «afebril»
 2. Tomar hemocultivo #2 — 🕐 antes de las 10:00
      «Tomar hemocultivo #2 antes de las 10»
 3. Reclamar Rx de tórax en radiología
      «Reclamar Rx de tórax en radiología»
DEF → DEF · cama 2
 4. 🧪 Creatinina 2.1 ayer, hoy 1.6
      «creatinina 2.1 ayer, hoy 1.6»
 5. Solicitar USG renal
      «Pedir USG renal»
 6. Solicitar IC a nefrología
      «IC a nefrología»
GHI → GHI · cama 3
 7. 💊 Furosemida 40 mg IV c/12h
      «furosemida 40 mg IV c/12h»
 8. Conseguir furosemida en farmacia — 🕐 antes de las 09:00
      «Conseguir furosemida en farmacia antes de las 9»
JKL → JKL · cama 4
 9. 💭 Sospecha (Dr): IVU
      «posible IVU»
 10. Tomar EGO
      «tomar EGO»
 11. Tomar urocultivo
      «urocultivo»
MNO → MNO · cama 5
 12. 🩺 Estable
      «estable»
 13. Llevar resumen de egreso a archivo
      «Llevar resumen de egreso a archivo»
PQR → PQR · cama 6
 ⚠️ 14. 💊 Glucometría c/6h
      «glucometría c/6h»
      ⛔ Contradicción (texto): «Glucometría c/6h» no conserva los valores de la nota (>250); la frase citada no permite restaurarlos sin ambigüedad. Según la nota: «Glucometría c/6h, avisar a R1 si glucometría mayor de 250».
 15. Avisar a R1 si glucometría mayor de 250
      «avisar a R1 si glucometría mayor de 250»
Sin paciente
 16. Preparar caso clínico para la sesión — 🕐 antes de las 14:00
      «Preparar caso clínico para la sesión de las 14:00»

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se guardan.

[1] [2] [3] [4] [5]
[6] [7] [8] [9] [10]
[11] [12] [13] [14 ⚠️] [15]
[16]
[✏️ Corregir] [➕ Guardar 15]
```

### 07:45 · Revisar la pieza 14 (⚠️)

```text
⚠️ Para poder guardarla falta: resolver la contradicción con la nota (⛔: elegí el valor de ese campo; «Ya está claro» no alcanza).
✏️ Editando pieza
💊 Glucometría c/6h
Tipo: Indicación del Dr · Fuente: pase
🛏 PQR · cama 6
Frase: «glucometría c/6h»
⛔ Contradicción (texto): «Glucometría c/6h» no conserva los valores de la nota (>250); la frase citada no permite restaurarlos sin ambigüedad. Según la nota: «Glucometría c/6h, avisar a R1 si glucometría mayor de 250».
   → Corregí el texto (✏️ Texto), usá la frase de la nota o mantené la propuesta.
📝 «Cama 6 PQR: glucometría c/6h, avisar a R1 si glucometría mayor de 250»

Tocá un campo para cambiarlo. La certeza solo cambia si la tocás vos.

[✏️ Texto] [🛏 Paciente]
[🩺 Clínico] [💭 Impresión] [🎯 Motivo]
[• 💊 Indicación] [🧪 Resultado] [📋 Encargo]
[📄 Usar la frase de la nota] [Mantener el texto propuesto]
[🚫 No guardar] [⬅ Listo]
```

### 07:45 · El usuario decide: mantener «Glucometría c/6h»

```text
✏️ Editando pieza
💊 Glucometría c/6h
Tipo: Indicación del Dr · Fuente: pase
🛏 PQR · cama 6
Frase: «glucometría c/6h»
✔ Resuelto (texto): «Glucometría c/6h» no conserva los valores de la nota (>250); la frase citada no permite restaurarlos sin ambigüedad. Según la nota: «Glucometría c/6h, avisar a R1 si glucometría mayor de 250». · Propuesta de la IA: «Glucometría c/6h» · Elegido: «Glucometría c/6h» (el usuario mantuvo la propuesta).
📝 «Cama 6 PQR: glucometría c/6h, avisar a R1 si glucometría mayor de 250»

Tocá un campo para cambiarlo. La certeza solo cambia si la tocás vos.

[✏️ Texto] [🛏 Paciente]
[🩺 Clínico] [💭 Impresión] [🎯 Motivo]
[• 💊 Indicación] [🧪 Resultado] [📋 Encargo]
[🚫 No guardar] [⬅ Listo]
```

### 07:45 · ➕ Guardar

```text
➕ Guardé 6 pieza(s) en el registro y 10 tarea(s) en tus pendientes:

ABC → ABC · cama 1
 1. 🩺 Afebril
 2. Tomar hemocultivo #2 — 🕐 antes de las 10:00
 3. Reclamar Rx de tórax en radiología
DEF → DEF · cama 2
 4. 🧪 Creatinina 2.1 ayer, hoy 1.6
 5. Solicitar USG renal
 6. Solicitar IC a nefrología
GHI → GHI · cama 3
 7. 💊 Furosemida 40 mg IV c/12h
 8. Conseguir furosemida en farmacia — 🕐 antes de las 09:00
JKL → JKL · cama 4
 9. 💭 Sospecha (Dr): IVU
 10. Tomar EGO
 11. Tomar urocultivo
MNO → MNO · cama 5
 12. 🩺 Estable
 13. Llevar resumen de egreso a archivo
PQR → PQR · cama 6
 14. 💊 Glucometría c/6h
 15. Avisar a R1 si glucometría mayor de 250
Sin paciente
 16. Preparar caso clínico para la sesión — 🕐 antes de las 14:00

[📋 Ver pendientes]
```

### 07:55 · /ronda al terminar el pase

```text
🩺 Ronda · 07:55
🛏 6 pacientes activos · 6 con pendientes
📌 10 pendientes · ⏰ 3 con hora hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
5. Cama 3 · GHI · Conseguir furosemida en farmacia
   ⏰ antes de las 09:00 (en 1 h 5 min)
1. Cama 1 · ABC · Tomar hemocultivo #2
   ⏰ antes de las 10:00 (en 2 h 5 min)
10. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 6 h 5 min)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · ⏰ antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 2 pend.
   3. Solicitar USG renal
   4. Solicitar IC a nefrología
▸ Cama 3 · GHI — 1 pend.
   5. Conseguir furosemida en farmacia · ⏰ antes de las 09:00
▸ Cama 4 · JKL — 2 pend.
   6. Tomar EGO
   7. Tomar urocultivo
▸ Cama 5 · MNO — 1 pend.
   8. Llevar resumen de egreso a archivo
▸ Cama 6 · PQR — 1 pend.
   9. Avisar a R1 si glucometría mayor de 250

⏸ EN ESPERA DE RESPUESTA
Nada en espera.

📋 GENERALES (sin paciente)
10. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[1] [2] [3] [4] [5] [6]
[7] [8] [9] [10]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c3 GHI]
[🛏 c4 JKL] [🛏 c5 MNO] [🛏 c6 PQR]
[📋 Tablero] [🔄 Actualizar]
```

### 08:20 · Abrir la tarea de farmacia desde /ronda

```text
🛏 GHI · cama 3
Conseguir furosemida en farmacia

Estado: Pendiente
Plazo: antes de las 09:00 (en 40 min)

[✓ Hecha] [⏸ En espera]
[🕐 Cambiar plazo] [✏️ Editar tarea]
[📝 Nota original] [✍️ Redactar solicitud]
[⬅ Volver]
```

### 08:20 · ✓ Hecha → /ronda actualizada

```text
✓ Hecha: GHI · cama 3 · Conseguir furosemida en farmacia

🩺 Ronda · 08:20
🛏 6 pacientes activos · 5 con pendientes
📌 9 pendientes · ⏰ 2 con hora hoy · ✅ 1 hecha hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
1. Cama 1 · ABC · Tomar hemocultivo #2
   ⏰ antes de las 10:00 (en 1 h 40 min)
9. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 5 h 40 min)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · ⏰ antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 2 pend.
   3. Solicitar USG renal
   4. Solicitar IC a nefrología
▸ Cama 4 · JKL — 2 pend.
   5. Tomar EGO
   6. Tomar urocultivo
▸ Cama 5 · MNO — 1 pend.
   7. Llevar resumen de egreso a archivo
▸ Cama 6 · PQR — 1 pend.
   8. Avisar a R1 si glucometría mayor de 250
Sin pendientes: cama 3 GHI

⏸ EN ESPERA DE RESPUESTA
Nada en espera.

📋 GENERALES (sin paciente)
9. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[↩ Deshacer]
[1] [2] [3] [4] [5] [6]
[7] [8] [9]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c4 JKL]
[🛏 c5 MNO] [🛏 c6 PQR] [🛏 c3 GHI]
[📋 Tablero] [🔄 Actualizar]
```

### 08:40 · Abrir la IC a nefrología

```text
🛏 DEF · cama 2
Solicitar IC a nefrología

Estado: Pendiente

[✓ Hecha] [⏸ En espera]
[🕐 Cambiar plazo] [✏️ Editar tarea]
[📝 Nota original] [✍️ Redactar solicitud]
[⬅ Volver]
```

### 08:40 · ⏸ En espera (la IC fue aceptada; falta que nefrología la vea)

```text
⏸ En espera: DEF · cama 2 · Solicitar IC a nefrología
¿Te recuerdo revisarla?

🩺 Ronda · 08:40
🛏 6 pacientes activos · 5 con pendientes
📌 8 pendientes · ⏰ 2 con hora hoy · ⏸ 1 en espera · ✅ 1 hecha hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
1. Cama 1 · ABC · Tomar hemocultivo #2
   ⏰ antes de las 10:00 (en 1 h 20 min)
9. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 5 h 20 min)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · ⏰ antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 1 pend., 1 en espera
   3. Solicitar USG renal
   ⏸ en espera: 4
▸ Cama 4 · JKL — 2 pend.
   5. Tomar EGO
   6. Tomar urocultivo
▸ Cama 5 · MNO — 1 pend.
   7. Llevar resumen de egreso a archivo
▸ Cama 6 · PQR — 1 pend.
   8. Avisar a R1 si glucometría mayor de 250
Sin pendientes: cama 3 GHI

⏸ EN ESPERA DE RESPUESTA
Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha.
4. Cama 2 · DEF · Solicitar IC a nefrología
   desde 08:40 · sin seguimiento

📋 GENERALES (sin paciente)
9. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[🔔 1 h] [🔔 2 h]
[🔔 4 h] [🔔 Próximas 7:00]
[↩ Deshacer]
[1] [2] [3] [4] [5] [6]
[7] [8] [9]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c4 JKL]
[🛏 c5 MNO] [🛏 c6 PQR] [🛏 c3 GHI]
[📋 Tablero] [🔄 Actualizar]
```

### 08:40 · 🔔 Seguimiento en 2 h

```text
🔔 Te aviso el 15/02 10:40 (hoy): DEF · cama 2 · Solicitar IC a nefrología

🩺 Ronda · 08:40
🛏 6 pacientes activos · 5 con pendientes
📌 8 pendientes · ⏰ 2 con hora hoy · ⏸ 1 en espera · ✅ 1 hecha hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
1. Cama 1 · ABC · Tomar hemocultivo #2
   ⏰ antes de las 10:00 (en 1 h 20 min)
9. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 5 h 20 min)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · ⏰ antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 1 pend., 1 en espera
   3. Solicitar USG renal
   ⏸ en espera: 4
▸ Cama 4 · JKL — 2 pend.
   5. Tomar EGO
   6. Tomar urocultivo
▸ Cama 5 · MNO — 1 pend.
   7. Llevar resumen de egreso a archivo
▸ Cama 6 · PQR — 1 pend.
   8. Avisar a R1 si glucometría mayor de 250
Sin pendientes: cama 3 GHI

⏸ EN ESPERA DE RESPUESTA
Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha.
4. Cama 2 · DEF · Solicitar IC a nefrología
   desde 08:40 · 🔔 15/02 10:40 (hoy)

📋 GENERALES (sin paciente)
9. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[1] [2] [3] [4] [5] [6]
[7] [8] [9]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c4 JKL]
[🛏 c5 MNO] [🛏 c6 PQR] [🛏 c3 GHI]
[📋 Tablero] [🔄 Actualizar]
```

### 08:40 · Abrir el USG renal

```text
🛏 DEF · cama 2
Solicitar USG renal

Estado: Pendiente

[✓ Hecha] [⏸ En espera]
[🕐 Cambiar plazo] [✏️ Editar tarea]
[📝 Nota original] [✍️ Redactar solicitud]
[⬅ Volver]
```

### 08:40 · ⏸ En espera (radiología lo programó)

```text
⏸ En espera: DEF · cama 2 · Solicitar USG renal
¿Te recuerdo revisarla?

🩺 Ronda · 08:40
🛏 6 pacientes activos · 5 con pendientes
📌 7 pendientes · ⏰ 2 con hora hoy · ⏸ 2 en espera · ✅ 1 hecha hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
1. Cama 1 · ABC · Tomar hemocultivo #2
   ⏰ antes de las 10:00 (en 1 h 20 min)
9. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 5 h 20 min)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · ⏰ antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 2 en espera
   ⏸ en espera: 3, 4
▸ Cama 4 · JKL — 2 pend.
   5. Tomar EGO
   6. Tomar urocultivo
▸ Cama 5 · MNO — 1 pend.
   7. Llevar resumen de egreso a archivo
▸ Cama 6 · PQR — 1 pend.
   8. Avisar a R1 si glucometría mayor de 250
Sin pendientes: cama 3 GHI

⏸ EN ESPERA DE RESPUESTA
Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha.
3. Cama 2 · DEF · Solicitar USG renal
   desde 08:40 · sin seguimiento
4. Cama 2 · DEF · Solicitar IC a nefrología
   desde 08:40 · 🔔 15/02 10:40 (hoy)

📋 GENERALES (sin paciente)
9. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[🔔 1 h] [🔔 2 h]
[🔔 4 h] [🔔 Próximas 7:00]
[↩ Deshacer]
[1] [2] [3] [4] [5] [6]
[7] [8] [9]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c4 JKL]
[🛏 c5 MNO] [🛏 c6 PQR] [🛏 c3 GHI]
[📋 Tablero] [🔄 Actualizar]
```

### 10:20 · /ronda a media mañana: el hemocultivo venció

```text
🩺 Ronda · 10:20
🛏 6 pacientes activos · 5 con pendientes
📌 7 pendientes · 🔴 1 vencida · ⏰ 1 con hora hoy · ⏸ 2 en espera · ✅ 1 hecha hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
1. Cama 1 · ABC · Tomar hemocultivo #2
   🔴 vencida · era antes de las 10:00 (hace 20 min)
9. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 3 h 40 min)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · 🔴 antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 2 en espera
   ⏸ en espera: 3, 4
▸ Cama 4 · JKL — 2 pend.
   5. Tomar EGO
   6. Tomar urocultivo
▸ Cama 5 · MNO — 1 pend.
   7. Llevar resumen de egreso a archivo
▸ Cama 6 · PQR — 1 pend.
   8. Avisar a R1 si glucometría mayor de 250
Sin pendientes: cama 3 GHI

⏸ EN ESPERA DE RESPUESTA
Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha.
3. Cama 2 · DEF · Solicitar USG renal
   desde 08:40 · sin seguimiento
4. Cama 2 · DEF · Solicitar IC a nefrología
   desde 08:40 · 🔔 15/02 10:40 (hoy)

📋 GENERALES (sin paciente)
9. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[1] [2] [3] [4] [5] [6]
[7] [8] [9]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c4 JKL]
[🛏 c5 MNO] [🛏 c6 PQR] [🛏 c3 GHI]
[📋 Tablero] [🔄 Actualizar]
```

### 11:00 · /paciente 5

```text
🛏 MNO · cama 5 · ingreso activo
Ingreso 1 de 1 · abierto en Ronda MD 15/02
Servicio: — · Sala: —
Sexo: — · Edad: —
Peso: — · SC: —
Fecha de ingreso: —

Diagnósticos:
—

Antecedentes: —

📚 Registro: 1 clínico · 0 impresión · 0 motivo · 0 indicación · 0 resultado
📋 1 pendiente(s) abierto(s) · 0 hecho(s)

[📝 Anotar] [🛏 Cambiar cama]
[Sexo:] [F] [M]
[Edad] [Peso] [SC]
[Servicio] [Sala] [F. ingreso]
[🩺 Diagnósticos] [Antecedentes] [Siglas]
[📚 Registro]
[🏁 Egresar] [⬅ Pacientes]
```

### 11:00 · 🏁 Egresar

```text
🏁 ¿Egresar a MNO · cama 5?
Se cierra este ingreso y se libera la cama 5. No se borra nada: la ficha y el registro quedan guardados.
Tiene 1 pendiente(s) abierto(s): no se cierran solos.

[🏁 Sí, egresar] [⬅ No]
```

### 11:00 · Confirmar egreso

```text
🏁 Egresado. Cama 5 libre. Nada se borró.

🛏 MNO · 🏁 egresado 15/02 · última cama 5
Ingreso 1 de 1 · abierto en Ronda MD 15/02
Servicio: — · Sala: —
Sexo: — · Edad: —
Peso: — · SC: —
Fecha de ingreso: —

Diagnósticos:
—

Antecedentes: —

📚 Registro: 1 clínico · 0 impresión · 0 motivo · 0 indicación · 0 resultado
📋 1 pendiente(s) abierto(s) · 0 hecho(s)

[📚 Registro]
[↩ Corregir egreso] [🏥 Nuevo ingreso]
[⬅ Pacientes]
```

### 11:00 · Nuevo paciente en la cama 5 (cama reutilizada)

```text
🆕 STU ingresado en cama 5. Completá la ficha con los botones.

🛏 STU · cama 5 · ingreso activo
Ingreso 1 de 1 · abierto en Ronda MD 15/02
Servicio: — · Sala: —
Sexo: — · Edad: —
Peso: — · SC: —
Fecha de ingreso: —

Diagnósticos:
—

Antecedentes: —

📚 Registro: 0 clínico · 0 impresión · 0 motivo · 0 indicación · 0 resultado
📋 0 pendiente(s) abierto(s) · 0 hecho(s)

[📝 Anotar] [🛏 Cambiar cama]
[Sexo:] [F] [M]
[Edad] [Peso] [SC]
[Servicio] [Sala] [F. ingreso]
[🩺 Diagnósticos] [Antecedentes] [Siglas]
[📚 Registro]
[🏁 Egresar] [⬅ Pacientes]
```

### 11:00 · /ronda: STU no hereda el pendiente de MNO

```text
🩺 Ronda · 11:00
🛏 6 pacientes activos · 4 con pendientes
📌 7 pendientes · 🔴 1 vencida · ⏰ 1 con hora hoy · ⏸ 2 en espera · ✅ 1 hecha hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
1. Cama 1 · ABC · Tomar hemocultivo #2
   🔴 vencida · era antes de las 10:00 (hace 1 h)
9. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 3 h)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · 🔴 antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 2 en espera
   ⏸ en espera: 3, 4
▸ Cama 4 · JKL — 2 pend.
   5. Tomar EGO
   6. Tomar urocultivo
▸ Cama 6 · PQR — 1 pend.
   7. Avisar a R1 si glucometría mayor de 250
Sin pendientes: cama 3 GHI, cama 5 STU

🏁 De pacientes egresados (siguen abiertas)
8. MNO · egresado · Llevar resumen de egreso a archivo

⏸ EN ESPERA DE RESPUESTA
Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha.
3. Cama 2 · DEF · Solicitar USG renal
   desde 08:40 · sin seguimiento
4. Cama 2 · DEF · Solicitar IC a nefrología
   desde 08:40 · 🔔 15/02 10:40 (hoy)

📋 GENERALES (sin paciente)
9. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[1] [2] [3] [4] [5] [6]
[7] [8] [9]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c4 JKL]
[🛏 c6 PQR] [🛏 c3 GHI] [🛏 c5 STU]
[📋 Tablero] [🔄 Actualizar]
```

### 12:30 · Respondió nefrología: abrir la IC

```text
🛏 DEF · cama 2
Solicitar IC a nefrología

Estado: En espera desde 08:40
🔔 Seguimiento: 15/02 10:40 (hoy)

[✓ Hecha] [↩ Volver a pendiente]
[🔔 Seguimiento…]
[🕐 Cambiar plazo] [✏️ Editar tarea]
[📝 Nota original] [✍️ Redactar solicitud]
[⬅ Volver]
```

### 12:30 · ✓ Hecha → /ronda actualizada

```text
✓ Hecha: DEF · cama 2 · Solicitar IC a nefrología

🩺 Ronda · 12:30
🛏 6 pacientes activos · 4 con pendientes
📌 7 pendientes · 🔴 1 vencida · ⏰ 1 con hora hoy · ⏸ 1 en espera · ✅ 2 hechas hoy

⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS
1. Cama 1 · ABC · Tomar hemocultivo #2
   🔴 vencida · era antes de las 10:00 (hace 2 h 30 min)
8. Preparar caso clínico para la sesión
   ⏰ antes de las 14:00 (en 1 h 30 min)
(Orden por hora anotada, no por prioridad clínica.)

🛏 POR PACIENTE
▸ Cama 1 · ABC — 2 pend.
   1. Tomar hemocultivo #2 · 🔴 antes de las 10:00
   2. Reclamar Rx de tórax en radiología
▸ Cama 2 · DEF — 1 en espera
   ⏸ en espera: 3
▸ Cama 4 · JKL — 2 pend.
   4. Tomar EGO
   5. Tomar urocultivo
▸ Cama 6 · PQR — 1 pend.
   6. Avisar a R1 si glucometría mayor de 250
Sin pendientes: cama 3 GHI, cama 5 STU

🏁 De pacientes egresados (siguen abiertas)
7. MNO · egresado · Llevar resumen de egreso a archivo

⏸ EN ESPERA DE RESPUESTA
Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha.
3. Cama 2 · DEF · Solicitar USG renal
   desde 08:40 · sin seguimiento

📋 GENERALES (sin paciente)
8. Preparar caso clínico para la sesión · ⏰ antes de las 14:00

Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.

[↩ Deshacer]
[1] [2] [3] [4] [5] [6]
[7] [8]
[🛏 c1 ABC] [🛏 c2 DEF] [🛏 c4 JKL]
[🛏 c6 PQR] [🛏 c3 GHI] [🛏 c5 STU]
[📋 Tablero] [🔄 Actualizar]
```

---

Llamadas a la IA (simulada, sin costo) en toda la jornada: 1, solo en /procesar. /ronda no usa IA.
