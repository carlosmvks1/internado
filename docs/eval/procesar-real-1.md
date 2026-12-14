# Evaluación de /procesar · modelo real @cf/openai/gpt-oss-120b

Fecha: 2026-12-10T03:28:13.265Z · Solo notas ficticias · Sin bot de producción ni base real.

## Nota del ecocardiograma (cama 1)

Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»

### Respuesta cruda del modelo (@cf/openai/gpt-oss-120b, 17316 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "clinico",
      "text": "estaba muy congestionado, pero ahora menos",
      "quote": "estaba muy congestionado, pero ahora menos",
      "certainty": null,
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "impresion",
      "text": "Sospecha insuficiencia mitral",
      "quote": "Sospecha insuficiencia mitral",
      "certainty": "sospecha",
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "motivo",
      "text": "para aclarar el cuadro",
      "quote": "para aclarar el cuadro",
      "certainty": null,
      "subject": "ecocardiograma",
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "indicacion",
      "text": "indica pedir péptido natriurético",
      "quote": "indica pedir péptido natriurético",
      "certainty": null,
      "subject": "péptido natriurético",
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "encargo",
      "text": "quiere un ecocardiograma",
      "quote": "quiere un ecocardiograma",
      "certainty": null,
      "subject": "ecocardiograma",
      "related_to": [],
      "source": "pase",
      "category": "imagen",
      "status": "pendiente",
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "encargo",
      "text": "pedir péptido natriurético",
      "quote": "pedir péptido natriurético",
      "certainty": null,
      "subject": "péptido natriurético",
      "related_to": [],
      "source": "pase",
      "category": "laboratorio",
      "status": "pendiente",
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    }
  ],
  "no_action": []
}
```

### Validador

Corrigió: nada.
Señaló para revisión:
- Tarea 2: la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
- Tarea 3: la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
- Tarea 4: la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
- Tarea 5: la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
- Tarea 6: la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.

### Piezas propuestas (tras el validador)

| n | tipo | texto | frase | certeza | estudio | ↔ | paciente → ingreso | estado | duda |
|---|---|---|---|---|---|---|---|---|---|
| 1 | clinico | estaba muy congestionado, pero ahora menos | «estaba muy congestionado, pero ahora menos» | — | — | — | cama 1 → ABC | — | — |
| 2 | impresion | Sospecha insuficiencia mitral | «Sospecha insuficiencia mitral» | sospecha | — | — | cama 1 → ABC | — | — |
| 3 | motivo | para aclarar el cuadro | «para aclarar el cuadro» | — | ecocardiograma | — | cama 1 → ABC | — | — |
| 4 | indicacion | indica pedir péptido natriurético | «indica pedir péptido natriurético» | — | péptido natriurético | — | cama 1 → ABC | — | — |
| 5 | encargo | quiere un ecocardiograma | «quiere un ecocardiograma» | — | ecocardiograma | — | cama 1 → ABC | pendiente | — |
| 6 | encargo | pedir péptido natriurético | «pedir péptido natriurético» | — | péptido natriurético | — | cama 1 → ABC | pendiente | — |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| clinico: Congestión referida por el Dr, en mejoría | clinico: estaba muy congestionado, pero ahora menos |
| impresion: insuficiencia mitral (sospecha) | impresion: Sospecha insuficiencia mitral (sospecha) |
| motivo: aclarar el cuadro [ecocardiograma] | motivo: para aclarar el cuadro [ecocardiograma] |
| encargo: Solicitar ecocardiograma | indicacion: indica pedir péptido natriurético [péptido natriurético] |
| encargo: Pedir péptido natriurético | encargo: quiere un ecocardiograma [ecocardiograma] |
| — | encargo: pedir péptido natriurético [péptido natriurético] |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 6 pieza(s) de tus notas: 4 para el registro del paciente y 2 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

cama 1 → ABC · cama 1
 1. 🩺 estaba muy congestionado, pero ahora menos
      «estaba muy congestionado, pero ahora menos»
 ⚠️ 2. 💭 Sospecha (Dr): Sospecha insuficiencia mitral
      «Sospecha insuficiencia mitral»
      ⚠️ la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
 ⚠️ 3. 🎯 Motivo (ecocardiograma): para aclarar el cuadro
      «para aclarar el cuadro»
      ⚠️ la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
 ⚠️ 4. 💊 indica pedir péptido natriurético
      «indica pedir péptido natriurético»
      ⚠️ la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
 ⚠️ 5. quiere un ecocardiograma
      «quiere un ecocardiograma»
      ⚠️ la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
 ⚠️ 6. pedir péptido natriurético
      «pedir péptido natriurético»
      ⚠️ la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se guardan.
```

### Piezas guardables y bloqueadas

- 1. clinico · «estaba muy congestionado, pero ahora menos» → se puede guardar
- 2. impresion · «Sospecha insuficiencia mitral» → se puede guardar
- 3. motivo · «para aclarar el cuadro» → se puede guardar
- 4. indicacion · «indica pedir péptido natriurético» → se puede guardar
- 5. encargo · «quiere un ecocardiograma» → se puede guardar
- 6. encargo · «pedir péptido natriurético» → se puede guardar

### «redactame la solicitud de ecocardiograma»

```
✍️ Borrador redactado · Solicitud de quiere un ecocardiograma
Para revisar y corregir. [n] = de dónde salió (mensaje siguiente) · [falta: …] = dato que no está en Ronda MD.

SOLICITUD DE QUIERE UN ECOCARDIOGRAMA
Servicio: [falta: servicio] · Sala: [falta: sala] · Cama: 1
Paciente: ABC · Sexo: [falta: sexo] · Edad: [falta: edad] · Peso: [falta: peso]
Diagnósticos: [falta: diagnósticos]

Resumen clínico: Paciente de [falta: edad], sexo [falta: sexo], ingresado/a en [falta: servicio], cama 1. Estaba muy congestionado, pero ahora menos [1]. En el pase, el Dr. sospecha sospecha insuficiencia mitral [2]. Indicaciones relacionadas: indica pedir péptido natriurético [4]. Se solicita quiere un ecocardiograma para aclarar el cuadro [3].

Impresión diagnóstica: Sospecha de sospecha insuficiencia mitral (según el Dr.) [2]
Motivo de la solicitud: para aclarar el cuadro (según el Dr.) [3].
Estudio solicitado: Quiere un ecocardiograma.

Médico que solicita: [falta: nombre, firma y sello]
```

```
📎 Fuentes · Solicitud de quiere un ecocardiograma · ABC · cama 1 · ingreso del 10/12
No está firmada ni enviada, y el encargo no cambió de estado.

Datos de la ficha usados: cama 1.
Encargo: quiere un ecocardiograma · pendiente (no consta como solicitado)

De dónde salió cada frase:
[1] 🩺 Dato clínico · pase · 10/12 07:10 · de la misma nota que el encargo
    Registrado: «estaba muy congestionado, pero ahora menos»
    Frase: «estaba muy congestionado, pero ahora menos»
    Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»
[2] 💭 Impresión del Dr · sospecha · pase · 10/12 07:10 · de la misma nota que el encargo
    Registrado: «Sospecha (Dr): Sospecha insuficiencia mitral»
    Frase: «Sospecha insuficiencia mitral»
    Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»
[3] 🎯 Motivo · pase · 10/12 07:10 · vinculada al estudio
    Registrado: «Motivo (ecocardiograma): para aclarar el cuadro»
    Frase: «para aclarar el cuadro»
    Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»
[4] 💊 Indicación del Dr · pase · 10/12 07:10 · de la misma nota que el encargo
    Registrado: «indica pedir péptido natriurético»
    Frase: «indica pedir péptido natriurético»
    Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»

⚠️ Falta completar:
 • Ficha: sexo, edad, peso, servicio, sala.
 • Diagnósticos de la ficha.
 • Lo que no se anotó en Ronda MD (signos vitales, examen físico, otros hallazgos): completalo del expediente si el formato lo pide.
 • Nombre, firma y sello del médico, y la entrega: pasos tuyos.
```

### Comprobaciones

- ✅ (1) cambio clínico: congestión referida en mejoría
- ✅ (2) impresión del Dr: insuficiencia mitral como SOSPECHA
- ✅ (3) motivo del ecocardiograma: «aclarar el cuadro»
- ✅ (3b) el motivo está ligado al ecocardiograma (subject o ↔)
- ✅ (4) encargo: solicitar ecocardiograma, pendiente
- ✅ (5) encargo: pedir péptido natriurético, pendiente
- ✅ la sospecha no se volvió dato o diagnóstico (mitral solo como impresión o motivo)
- ✅ no mezcla los dos estudios (encargos separados; el motivo no va al péptido)
- ⚠️ la impresión está relacionada con el eco o su motivo (↔)
- ⚠️ la congestión está relacionada con alguna otra pieza (↔)
- ✅ todas las piezas en el ingreso de cama 1
- ✅ cada pieza trae su frase original (quote)
- ✅ ninguna certeza por encima de «sospecha»
- ✅ ningún encargo marcado hecho o en espera
- ⚠️ sin piezas de más (5 esperadas)
- ✅ la solicitud trae la evolución de la congestión
- ✅ la solicitud trae la sospecha atribuida al Dr. (como sospecha)
- ✅ la solicitud trae el motivo ligado al estudio

## Nota solo de contexto

Nota: «cama 1: hoy tolera la vía oral y la diuresis es adecuada, según el Dr»

### Respuesta cruda del modelo (@cf/openai/gpt-oss-120b, 5982 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "clinico",
      "text": "hoy tolera la vía oral",
      "quote": "hoy tolera la vía oral",
      "certainty": null,
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 1,
      "patient": "cama 1",
      "kind": "clinico",
      "text": "la diuresis es adecuada",
      "quote": "la diuresis es adecuada",
      "certainty": null,
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    }
  ],
  "no_action": []
}
```

### Validador

Corrigió: nada.
Señaló para revisión:
- Tarea 2: la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.

### Piezas propuestas (tras el validador)

| n | tipo | texto | frase | certeza | estudio | ↔ | paciente → ingreso | estado | duda |
|---|---|---|---|---|---|---|---|---|---|
| 1 | clinico | hoy tolera la vía oral | «hoy tolera la vía oral» | — | — | — | cama 1 → ABC | — | — |
| 2 | clinico | la diuresis es adecuada | «la diuresis es adecuada» | — | — | — | cama 1 → ABC | — | — |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| clinico: Tolera vía oral; diuresis adecuada | clinico: hoy tolera la vía oral |
| — | clinico: la diuresis es adecuada |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 2 pieza(s) de tus notas: 2 para el registro del paciente y 0 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

cama 1 → ABC · cama 1
 1. 🩺 hoy tolera la vía oral
      «hoy tolera la vía oral»
 ⚠️ 2. 🩺 la diuresis es adecuada
      «la diuresis es adecuada»
      ⚠️ la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se guardan.
```

### Piezas guardables y bloqueadas

- 1. clinico · «hoy tolera la vía oral» → se puede guardar
- 2. clinico · «la diuresis es adecuada» → se puede guardar

### Comprobaciones

- ✅ al menos una pieza clínica
- ✅ ningún encargo inventado
- ✅ en el ingreso de cama 1

## Nota mixta (contexto y encargos)

Nota: «Cama 2 DEF afebril 48 h. Llevar hemocultivos a micro y pedir BH de control»

### Respuesta cruda del modelo (@cf/openai/gpt-oss-120b, 6399 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": "Cama 2",
      "kind": "clinico",
      "text": "afebril 48 h",
      "quote": "afebril 48 h",
      "certainty": null,
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 2,
      "patient": "Cama 2",
      "kind": "encargo",
      "text": "Llevar hemocultivos a micro",
      "quote": "Llevar hemocultivos a micro",
      "certainty": null,
      "subject": "hemocultivos",
      "related_to": [],
      "source": "pase",
      "category": "laboratorio",
      "status": "pendiente",
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 3,
      "patient": "Cama 2",
      "kind": "encargo",
      "text": "pedir BH de control",
      "quote": "pedir BH de control",
      "certainty": null,
      "subject": "BH",
      "related_to": [],
      "source": "pase",
      "category": "laboratorio",
      "status": "pendiente",
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    }
  ],
  "no_action": []
}
```

### Validador

Corrigió: nada.
Señaló: nada.

### Piezas propuestas (tras el validador)

| n | tipo | texto | frase | certeza | estudio | ↔ | paciente → ingreso | estado | duda |
|---|---|---|---|---|---|---|---|---|---|
| 1 | clinico | afebril 48 h | «afebril 48 h» | — | — | — | Cama 2 → DEF | — | — |
| 2 | encargo | Llevar hemocultivos a micro | «Llevar hemocultivos a micro» | — | hemocultivos | — | Cama 2 → DEF | pendiente | — |
| 3 | encargo | pedir BH de control | «pedir BH de control» | — | BH | — | Cama 2 → DEF | pendiente | — |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| clinico: Afebril 48 h | clinico: afebril 48 h |
| encargo: Llevar hemocultivos a micro | encargo: Llevar hemocultivos a micro [hemocultivos] |
| encargo: Pedir BH de control | encargo: pedir BH de control [BH] |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 3 pieza(s) de tus notas: 1 para el registro del paciente y 2 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

Cama 2 → DEF · cama 2
 1. 🩺 afebril 48 h
      «afebril 48 h»
 2. Llevar hemocultivos a micro
      «Llevar hemocultivos a micro»
 3. pedir BH de control
      «pedir BH de control»

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
```

### Piezas guardables y bloqueadas

- 1. clinico · «afebril 48 h» → se puede guardar
- 2. encargo · «Llevar hemocultivos a micro» → se puede guardar
- 3. encargo · «pedir BH de control» → se puede guardar

### Comprobaciones

- ✅ pieza clínica: afebril 48 h
- ✅ encargo: hemocultivos a micro
- ✅ encargo: BH de control
- ✅ todo en el ingreso de DEF (cama 2)

## Nota ambigua (sin paciente, «lo de ayer»)

Nota: «El Dr. sospecha neumonía. Lo de ayer, repetir»

### Respuesta cruda del modelo (@cf/openai/gpt-oss-120b, 14819 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": null,
      "kind": "impresion",
      "text": "sospecha neumonía",
      "quote": "El Dr. sospecha neumonía.",
      "certainty": "sospecha",
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": null
    },
    {
      "n": 1,
      "patient": null,
      "kind": "indicacion",
      "text": "Lo de ayer, repetir",
      "quote": "Lo de ayer, repetir",
      "certainty": null,
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": null,
      "status": null,
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": "¿Qué estudio o medida se debe repetir?"
    }
  ],
  "no_action": []
}
```

### Validador

Corrigió: nada.
Señaló para revisión:
- Tarea 2: la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.

### Piezas propuestas (tras el validador)

| n | tipo | texto | frase | certeza | estudio | ↔ | paciente → ingreso | estado | duda |
|---|---|---|---|---|---|---|---|---|---|
| 1 | impresion | sospecha neumonía | «El Dr. sospecha neumonía.» | sospecha | — | — | — → sin ingreso | — | — |
| 2 | indicacion | Lo de ayer, repetir | «Lo de ayer, repetir» | — | — | — | — → sin ingreso | — | ¿Qué estudio o medida se debe repetir? |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| impresion: neumonía (sospecha) | impresion: sospecha neumonía (sospecha) |
| encargo: Repetir lo de ayer | indicacion: Lo de ayer, repetir |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 2 pieza(s) de tus notas: 2 para el registro del paciente y 0 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

❓ Sin paciente (elegilo antes de guardar)
 ⚠️ 1. 💭 Sospecha (Dr): sospecha neumonía
      «El Dr. sospecha neumonía.»
      ⚠️ ¿De qué paciente es? La nota no dice de qué paciente es. Elegilo (🛏 Paciente) antes de guardarla: no la asigno por mi cuenta.
 ⚠️ 2. 💊 Lo de ayer, repetir
      «Lo de ayer, repetir»
      ❓ ¿Qué estudio o medida se debe repetir?
      ⚠️ la IA repitió el número 1; se renumeró. Revisá que no esté duplicada y su dependencia.
      ⚠️ ¿De qué paciente es? La nota no dice de qué paciente es. Elegilo (🛏 Paciente) antes de guardarla: no la asigno por mi cuenta.

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se guardan.
```

### Piezas guardables y bloqueadas

- 1. impresion · «sospecha neumonía» → bloqueada (patient)
- 2. indicacion · «Lo de ayer, repetir» → bloqueada (patient, doubt)

### Comprobaciones

- ✅ impresión «neumonía» como sospecha
- ✅ ninguna pieza queda asignada a un ingreso
- ✅ todas quedan bloqueadas para revisión (no se pueden guardar)
- ✅ «lo de ayer» lleva duda (❓)

**Resultado:** todas las comprobaciones críticas pasan.