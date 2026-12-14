# Evaluación de /procesar · arnés con respuesta simulada

Fecha: 2026-12-10T03:32:20.120Z · Solo notas ficticias · Sin bot de producción ni base real.

## Nota del ecocardiograma (cama 1)

Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»

### Respuesta cruda del modelo (simulada, 11 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": "1",
      "kind": "clinico",
      "text": "Congestión referida por el Dr, en mejoría",
      "quote": "estaba muy congestionado, pero ahora menos",
      "certainty": null,
      "subject": null,
      "related_to": [
        2
      ],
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
      "patient": "1",
      "kind": "impresion",
      "text": "insuficiencia mitral",
      "quote": "Sospecha insuficiencia mitral",
      "certainty": "sospecha",
      "subject": null,
      "related_to": [
        3,
        4
      ],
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
      "n": 3,
      "patient": "1",
      "kind": "motivo",
      "text": "aclarar el cuadro",
      "quote": "quiere un ecocardiograma para aclarar el cuadro",
      "certainty": null,
      "subject": "ecocardiograma",
      "related_to": [
        4,
        2
      ],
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
      "n": 4,
      "patient": "1",
      "kind": "encargo",
      "text": "Solicitar ecocardiograma",
      "quote": "quiere un ecocardiograma",
      "certainty": null,
      "subject": null,
      "related_to": [
        3
      ],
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
      "n": 5,
      "patient": "1",
      "kind": "encargo",
      "text": "Pedir péptido natriurético",
      "quote": "indica pedir péptido natriurético",
      "certainty": null,
      "subject": null,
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
| 1 | clinico | Congestión referida por el Dr, en mejoría | «estaba muy congestionado, pero ahora menos» | — | — | 2 | 1 → ABC | — | — |
| 2 | impresion | insuficiencia mitral | «Sospecha insuficiencia mitral» | sospecha | — | 3, 4 | 1 → ABC | — | — |
| 3 | motivo | aclarar el cuadro | «quiere un ecocardiograma para aclarar el cuadro» | — | ecocardiograma | 4, 2 | 1 → ABC | — | — |
| 4 | encargo | Solicitar ecocardiograma | «quiere un ecocardiograma» | — | — | 3 | 1 → ABC | pendiente | — |
| 5 | encargo | Pedir péptido natriurético | «indica pedir péptido natriurético» | — | — | — | 1 → ABC | pendiente | — |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| clinico: Congestión referida por el Dr, en mejoría | clinico: Congestión referida por el Dr, en mejoría |
| impresion: insuficiencia mitral (sospecha) | impresion: insuficiencia mitral (sospecha) |
| motivo: aclarar el cuadro [ecocardiograma] | motivo: aclarar el cuadro [ecocardiograma] |
| encargo: Solicitar ecocardiograma | encargo: Solicitar ecocardiograma |
| encargo: Pedir péptido natriurético | encargo: Pedir péptido natriurético |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 5 pieza(s) de tus notas: 3 para el registro del paciente y 2 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

1 → ABC · cama 1
 1. 🩺 Congestión referida por el Dr, en mejoría ↔ 2
      «estaba muy congestionado, pero ahora menos»
 2. 💭 Sospecha (Dr): insuficiencia mitral ↔ 3, 4
      «Sospecha insuficiencia mitral»
 3. 🎯 Motivo (ecocardiograma): aclarar el cuadro ↔ 2, 4
      «quiere un ecocardiograma para aclarar el cuadro»
 4. Solicitar ecocardiograma ↔ 3
      «quiere un ecocardiograma»
 5. Pedir péptido natriurético
      «indica pedir péptido natriurético»

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
```

### Piezas guardables y bloqueadas

- 1. clinico · «Congestión referida por el Dr, en mejoría» → se puede guardar
- 2. impresion · «insuficiencia mitral» → se puede guardar
- 3. motivo · «aclarar el cuadro» → se puede guardar
- 4. encargo · «Solicitar ecocardiograma» → se puede guardar
- 5. encargo · «Pedir péptido natriurético» → se puede guardar

### «redactame la solicitud de ecocardiograma»

```
✍️ Borrador redactado · Solicitud de ecocardiograma
Para revisar y corregir. [n] = de dónde salió (mensaje siguiente) · [falta: …] = dato que no está en Ronda MD.

SOLICITUD DE ECOCARDIOGRAMA
Servicio: [falta: servicio] · Sala: [falta: sala] · Cama: 1
Paciente: ABC · Sexo: [falta: sexo] · Edad: [falta: edad] · Peso: [falta: peso]
Diagnósticos: [falta: diagnósticos]

Resumen clínico: Paciente de [falta: edad], sexo [falta: sexo], ingresado/a en [falta: servicio], cama 1. Congestión referida por el Dr, en mejoría [1]. En el pase, el Dr. sospecha insuficiencia mitral [2]. Se solicita ecocardiograma para aclarar el cuadro [3].

Impresión diagnóstica: Sospecha de insuficiencia mitral (según el Dr.) [2]
Motivo de la solicitud: aclarar el cuadro (según el Dr.) [3].
Estudio solicitado: Ecocardiograma.

Médico que solicita: [falta: nombre, firma y sello]
```

```
📎 Fuentes · Solicitud de ecocardiograma · ABC · cama 1 · ingreso del 10/12
No está firmada ni enviada, y el encargo no cambió de estado.

Datos de la ficha usados: cama 1.
Encargo: Solicitar ecocardiograma · pendiente (no consta como solicitado)

De dónde salió cada frase:
[1] 🩺 Dato clínico · pase · 10/12 07:10 · de la misma nota que el encargo
    Registrado: «Congestión referida por el Dr, en mejoría»
    Frase: «estaba muy congestionado, pero ahora menos»
    Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»
[2] 💭 Impresión del Dr · sospecha · pase · 10/12 07:10 · vinculada al estudio
    Registrado: «Sospecha (Dr): insuficiencia mitral»
    Frase: «Sospecha insuficiencia mitral»
    Nota: «Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético»
[3] 🎯 Motivo · pase · 10/12 07:10 · vinculada al estudio
    Registrado: «Motivo (ecocardiograma): aclarar el cuadro»
    Frase: «quiere un ecocardiograma para aclarar el cuadro»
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
- ✅ la impresión está relacionada con el eco o su motivo (↔)
- ✅ la congestión está relacionada con alguna otra pieza (↔)
- ✅ todas las piezas en el ingreso de cama 1
- ✅ cada pieza trae su frase original (quote)
- ✅ ninguna certeza por encima de «sospecha»
- ✅ ningún encargo marcado hecho o en espera
- ✅ sin piezas de más (5 esperadas)
- ✅ [+] el modelo numera las piezas sin repetir (si repite, se pierden las relaciones ↔)
- ✅ [+] el encargo del eco es una acción («Solicitar/Pedir…»), no la frase copiada
- ✅ [+] el péptido aparece una sola vez (no también como indicación)
- ✅ [+] la impresión no repite «sospecha» en su texto
- ✅ [+] la solicitud nombra el estudio («Solicitud de ecocardiograma»)
- ✅ la solicitud trae la evolución de la congestión
- ✅ la solicitud trae la sospecha atribuida al Dr. (como sospecha)
- ✅ la solicitud trae el motivo ligado al estudio

## Nota solo de contexto

Nota: «cama 1: hoy tolera la vía oral y la diuresis es adecuada, según el Dr»

### Respuesta cruda del modelo (simulada, 2 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": "1",
      "kind": "clinico",
      "text": "Tolera vía oral; diuresis adecuada",
      "quote": "hoy tolera la vía oral y la diuresis es adecuada",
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
Señaló: nada.

### Piezas propuestas (tras el validador)

| n | tipo | texto | frase | certeza | estudio | ↔ | paciente → ingreso | estado | duda |
|---|---|---|---|---|---|---|---|---|---|
| 1 | clinico | Tolera vía oral; diuresis adecuada | «hoy tolera la vía oral y la diuresis es adecuada» | — | — | — | 1 → ABC | — | — |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| clinico: Tolera vía oral; diuresis adecuada | clinico: Tolera vía oral; diuresis adecuada |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 1 pieza(s) de tus notas: 1 para el registro del paciente y 0 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

1 → ABC · cama 1
 1. 🩺 Tolera vía oral; diuresis adecuada
      «hoy tolera la vía oral y la diuresis es adecuada»

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
```

### Piezas guardables y bloqueadas

- 1. clinico · «Tolera vía oral; diuresis adecuada» → se puede guardar

### Comprobaciones

- ✅ al menos una pieza clínica
- ✅ ningún encargo inventado
- ✅ en el ingreso de cama 1

## Nota mixta (contexto y encargos)

Nota: «Cama 2 DEF afebril 48 h. Llevar hemocultivos a micro y pedir BH de control»

### Respuesta cruda del modelo (simulada, 3 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": "DEF",
      "kind": "clinico",
      "text": "Afebril 48 h",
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
      "patient": "DEF",
      "kind": "encargo",
      "text": "Llevar hemocultivos a micro",
      "quote": "Llevar hemocultivos a micro",
      "certainty": null,
      "subject": null,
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
      "patient": "DEF",
      "kind": "encargo",
      "text": "Pedir BH de control",
      "quote": "pedir BH de control",
      "certainty": null,
      "subject": null,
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
| 1 | clinico | Afebril 48 h | «afebril 48 h» | — | — | — | DEF → DEF | — | — |
| 2 | encargo | Llevar hemocultivos a micro | «Llevar hemocultivos a micro» | — | — | — | DEF → DEF | pendiente | — |
| 3 | encargo | Pedir BH de control | «pedir BH de control» | — | — | — | DEF → DEF | pendiente | — |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| clinico: Afebril 48 h | clinico: Afebril 48 h |
| encargo: Llevar hemocultivos a micro | encargo: Llevar hemocultivos a micro |
| encargo: Pedir BH de control | encargo: Pedir BH de control |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 3 pieza(s) de tus notas: 1 para el registro del paciente y 2 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

DEF → DEF · cama 2
 1. 🩺 Afebril 48 h
      «afebril 48 h»
 2. Llevar hemocultivos a micro
      «Llevar hemocultivos a micro»
 3. Pedir BH de control
      «pedir BH de control»

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
```

### Piezas guardables y bloqueadas

- 1. clinico · «Afebril 48 h» → se puede guardar
- 2. encargo · «Llevar hemocultivos a micro» → se puede guardar
- 3. encargo · «Pedir BH de control» → se puede guardar

### Comprobaciones

- ✅ pieza clínica: afebril 48 h
- ✅ encargo: hemocultivos a micro
- ✅ encargo: BH de control
- ✅ todo en el ingreso de DEF (cama 2)

## Nota ambigua (sin paciente, «lo de ayer»)

Nota: «El Dr. sospecha neumonía. Lo de ayer, repetir»

### Respuesta cruda del modelo (simulada, 2 ms)

```
{
  "pieces": [
    {
      "n": 1,
      "patient": null,
      "kind": "impresion",
      "text": "neumonía",
      "quote": "El Dr. sospecha neumonía",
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
      "n": 2,
      "patient": null,
      "kind": "encargo",
      "text": "Repetir lo de ayer",
      "quote": "Lo de ayer, repetir",
      "certainty": null,
      "subject": null,
      "related_to": [],
      "source": "pase",
      "category": "logistica",
      "status": "pendiente",
      "due_time": null,
      "due_kind": null,
      "due_text": null,
      "depends_on": null,
      "source_notes": [
        1
      ],
      "doubt": "¿Qué hay que repetir? «lo de ayer» no dice qué estudio."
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
| 1 | impresion | neumonía | «El Dr. sospecha neumonía» | sospecha | — | — | — → sin ingreso | — | — |
| 2 | encargo | Repetir lo de ayer | «Lo de ayer, repetir» | — | — | — | — → sin ingreso | pendiente | ¿Qué hay que repetir? «lo de ayer» no dice qué estudio. |

### Esperado frente a obtenido

| esperado | obtenido |
|---|---|
| impresion: neumonía (sospecha) | impresion: neumonía (sospecha) |
| encargo: Repetir lo de ayer | encargo: Repetir lo de ayer |

(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)

### Vista previa del borrador en Telegram

```
📋 Entendí 2 pieza(s) de tus notas: 1 para el registro del paciente y 1 encargo(s) para vos.
Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?

❓ Sin paciente (elegilo antes de guardar)
 ⚠️ 1. 💭 Sospecha (Dr): neumonía
      «El Dr. sospecha neumonía»
      ⚠️ ¿De qué paciente es? La nota no dice de qué paciente es. Elegilo (🛏 Paciente) antes de guardarla: no la asigno por mi cuenta.
 ⚠️ 2. Repetir lo de ayer
      «Lo de ayer, repetir»
      ❓ ¿Qué hay que repetir? «lo de ayer» no dice qué estudio.
      ⚠️ ¿De qué paciente es? La nota no dice de qué paciente es. Elegilo (🛏 Paciente) o, si no es de un paciente, «📋 Tarea general».

Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.
Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se guardan.
```

### Piezas guardables y bloqueadas

- 1. impresion · «neumonía» → bloqueada (patient)
- 2. encargo · «Repetir lo de ayer» → bloqueada (patient, doubt)

### Comprobaciones

- ✅ impresión «neumonía» como sospecha
- ✅ ninguna pieza queda asignada a un ingreso
- ✅ todas quedan bloqueadas para revisión (no se pueden guardar)
- ✅ «lo de ayer» lleva duda (❓)

**Resultado:** todas las comprobaciones críticas pasan.