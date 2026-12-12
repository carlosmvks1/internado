# Evaluación v0.5.2 — resultados PARCIALES (corrida interrumpida)

**No es el informe final.** La corrida oficial (24 escenarios × 5) se detuvo a las 84 corridas válidas porque agotó la cuota gratuita diaria de Workers AI (10 000 neuronas). El script de entonces guardaba los resultados solo al final, así que se perdieron las respuestas crudas. Esta tabla sale únicamente de las líneas del registro (`registro-corrida-interrumpida.log`). La puntuación se hizo con el evaluador de ese momento, que tenía errores que ya están corregidos (ver notas).

Escenarios sin ejecutar: contexto_dias, expediente, estados, indicaciones, general, dos_pacientes_hora. vaga_aquello y vaga_resuelta quedaron incompletos.

"Variabilidad" = número de resultados distintos entre corridas (1/5 = las cinco iguales).

| Escenario | Corridas | Recuperada | Omitida | Inventada | Duplicados | Paciente | Certeza/estado | Ambigüedad | Redacción | Tiempo (mediana) | Variabilidad |
|---|---|---|---|---|---|---|---|---|---|---|---|
| eco | 5 | 25/25 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | 5.0 (5/5 IA verificada) | 29.3 s | 1/5 |
| contexto | 5 | 10/10 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 20.2 s | 1/5 |
| mixta | 5 | 15/15 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 18.5 s | 1/5 |
| ambigua | 5 | 10/10 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 21.2 s | 1/5 |
| abreviaturas | 5 | 30/30 (100%) | 0 | 0 | 2 | 6 | 0 | 0 | — | 32.5 s | 3/5 |
| ortografia | 5 | 25/25 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | 4.8 (4/5 IA verificada) | 36.6 s | 1/5 |
| fragmentada | 5 | 5/5 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 40.4 s | 1/5 |
| negacion | 5 | 5/5 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 13.3 s | 1/5 |
| correccion | 5 | 5/5 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 66.7 s | 1/5 |
| certezas | 5 | 10/10 (100%) | 0 | 0 | 0 | 0 | 5 | 0 | — | 10.6 s | 1/5 |
| confirmada | 5 | 10/10 (100%) | 0 | 1 | 0 | 0 | 0 | 0 | — | 13.4 s | 2/5 |
| multi_camas | 5 | 10/15 (67%) | 5 (sonda 0/5) | 0 | 0 | 0 | 0 | 0 | — | 17.3 s | 1/5 |
| multi_siglas | 5 | 15/15 (100%) | 0 | 0 | 5 | 0 | 0 | 0 | — | 15.6 s | 1/5 |
| repetidos_legitimos | 5 | 10/10 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 13.7 s | 1/5 |
| repetidos_dup | 5 | 5/5 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 46.8 s | 1/5 |
| vaga_mismo | 5 | 5/5 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 9.2 s | 1/5 |
| vaga_aquello | 3 | 3/3 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 7.4 s | 1/3 |
| vaga_resuelta | 1 | 1/1 (100%) | 0 | 0 | 0 | 0 | 0 | 0 | — | 25.9 s | 1/1 |
| **Total** | **84** | **199/204 (98%)** | **5** | **1** | **7** | **6** | **5** | **0** | | mediana 19.9 s · máx 88.6 s | |

## Notas sobre los errores contados

- **multi_siglas, dup 5**: fue un error del evaluador. La palabra «glucosa» de un aviso se contaba como glucometría repetida. Ya está corregido.
- **confirmada, inv 1**: probablemente fue el evaluador, que tomó «tracto urinario» como invento al expandir IVU. Ya está corregido.
- **abreviaturas, pac 6 en la corrida 5**: lo más probable es la etiqueta «C3 GHI». Ahora `resolveLabel` busca primero una coincidencia exacta y después la cama. No se puede confirmar porque se perdió la respuesta cruda.
- **abreviaturas, dup 2 (corridas 1 y 4)**, **certezas, cer 1 en las 5 corridas** y **multi_camas, «sonda» omitida en las 5**: la causa no se conoce porque se perdió la respuesta cruda. Hay que investigarlo cuando se repita la corrida.
