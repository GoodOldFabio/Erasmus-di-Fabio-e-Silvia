#!/usr/bin/env python3
"""
Fetch live 2026-27 course schedules, rooms, professors, exam dates from
Universitat de València (UV) official public endpoints AND shared visit/event
issues from GitHub (GoodOldFabio/Erasmus-di-Fabio-e-Silvia).

Uses ONLY Python 3 standard library.
"""

from __future__ import annotations

import datetime as dt
import html as html_lib
import json
import re
import sys
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
JSON_OUT = DATA_DIR / "schedule.json"
EVENTS_OUT = DATA_DIR / "events.json"
JS_OUT = DATA_DIR / "fallback-data.js"

GITHUB_REPO = "GoodOldFabio/Erasmus-di-Fabio-e-Silvia"

HOLIDAYS: list[dict[str, str]] = [
    {"date": "2027-03-15", "name": "Fallas (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-16", "name": "Fallas (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-17", "name": "Fallas (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-18", "name": "Fallas (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-19", "name": "San José / Fallas (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-20", "name": "Fallas (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-26", "name": "Venerdì Santo (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-27", "name": "Sabato Santo (Festivo UV)", "type": "holiday"},
    {"date": "2027-03-29", "name": "Vacanze di Pasqua (No lezioni)", "type": "noclass"},
    {"date": "2027-03-30", "name": "Vacanze di Pasqua (No lezioni)", "type": "noclass"},
    {"date": "2027-03-31", "name": "Vacanze di Pasqua (No lezioni)", "type": "noclass"},
    {"date": "2027-04-01", "name": "Vacanze di Pasqua (No lezioni)", "type": "noclass"},
    {"date": "2027-04-02", "name": "Vacanze di Pasqua (No lezioni)", "type": "noclass"},
    {"date": "2027-04-03", "name": "Sabato di Pasqua (Festivo UV)", "type": "holiday"},
    {"date": "2027-04-05", "name": "San Vicente Ferrer (Festivo València)", "type": "holiday"},
    {"date": "2027-05-01", "name": "Festa dei Lavoratori (Festivo)", "type": "holiday"},
    {"date": "2027-06-24", "name": "San Juan / Sant Joan (Festivo)", "type": "holiday"},
]
NO_CLASS_DATES = {h["date"] for h in HOLIDAYS}

MILESTONES: list[dict[str, str]] = [
    {
        "date": "2027-01-25",
        "endDate": "2027-01-25",
        "title": "Welcome Day Generale UV",
        "category": "admin",
        "location": "Universitat de València (verifica email ORI)",
        "notes": "Sessione di benvenuto generale per studenti Erasmus incoming 2° semestre.",
    },
    {
        "date": "2027-01-29",
        "endDate": "2027-01-29",
        "title": "Welcome Session Facultat d'Economia",
        "category": "admin",
        "location": "Campus dels Tarongers — Facultat d'Economia",
        "notes": "Sessione di benvenuto specifica della facoltà di accoglienza (BIA / Economia).",
    },
    {
        "date": "2027-02-01",
        "endDate": "2027-02-01",
        "title": "Inizio Lezioni 2° Semestre (Spring 2027)",
        "category": "milestone",
        "location": "Tarongers & Burjassot",
        "notes": "Apertura ufficiale del secondo quadrimestre UV e finestra cambi ORI (1–12 febbraio).",
    },
    {
        "date": "2027-02-12",
        "endDate": "2027-02-12",
        "title": "Scadenza finestra cambi iscrizione ORI",
        "category": "admin",
        "location": "Ufficio Relazioni Internazionali (ORI)",
        "notes": "Ultimo giorno della finestra 1–12 febbraio per eventuali richieste di modifica gruppo/materie.",
    },
    {
        "date": "2027-05-21",
        "endDate": "2027-05-21",
        "title": "Ultimo giorno di lezioni 2° Semestre",
        "category": "milestone",
        "location": "Tutti i campus UV",
        "notes": "Fine ufficiale delle lezioni frontali e dei laboratori. Da lunedì 24 maggio inizia la 1ª convocatòria.",
    },
    {
        "date": "2027-05-24",
        "endDate": "2027-06-11",
        "title": "Finestra Esami — 1ª Convocatòria",
        "category": "exam_window",
        "location": "Tarongers & Burjassot",
        "notes": "Primo appello ufficiale del 2° semestre (24 maggio – 11 giugno 2027).",
    },
    {
        "date": "2027-06-25",
        "endDate": "2027-07-02",
        "title": "Finestra Esami — 2ª Convocatòria",
        "category": "exam_window",
        "location": "Tarongers & Burjassot",
        "notes": "Secondo appello di recupero (25 giugno – 2 luglio 2027). Fine Erasmus.",
    },
]

WEEKDAY_MAP = {
    "monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6,
    "lunes": 0, "martes": 1, "miércoles": 2, "miercoles": 2, "jueves": 3, "viernes": 4, "sábado": 5, "sabado": 5, "domingo": 6,
    "dilluns": 0, "dimarts": 1, "dimecres": 2, "dijous": 3, "divendres": 4, "dissabte": 5, "diumenge": 6,
}

WEEKDAY_IT = {
    0: "Lunedì", 1: "Martedì", 2: "Mercoledì", 3: "Giovedì", 4: "Venerdì", 5: "Sabato", 6: "Domenica",
}

# Verified official UV professor contact & tutoring directory
PROFESSORS_DIRECTORY: dict[str, dict[str, str]] = {
    "JOAQUIN DIAZ BOILS": {
        "name": "Joaquín Díaz Boils",
        "email": "joaquin.diaz@uv.es",
        "phone": "+34 96 382 84 24",
        "office": "Despatx 2E09 — Facultat d'Economia (Tarongers)",
        "department": "Departament d'Economia Aplicada",
        "tutoring": "Martedì 09:00–12:00 (+ tutorías elettroniche via Aula Virtual / email)",
        "directoryUrl": "https://www.uv.es/uvweb/universidad/es/directorio-1285845048380.html",
    },
    "ARIADNA FUERTES SEDER": {
        "name": "Ariadna Fuertes Seder",
        "email": "ariadna.fuertes@uv.es",
        "phone": "+34 963 543 565",
        "office": "ETSE-UV — Departament d'Informàtica (Burjassot)",
        "department": "Departament d'Informàtica",
        "tutoring": "Orari pubblicati su Aula Virtual a inizio semestre · sempre disponibile su appuntamento via email",
        "directoryUrl": "https://www.uv.es/uvweb/universidad/es/directorio-1285845048380.html",
    },
    "CRISTINA PORTALES RICART": {
        "name": "Cristina Portalés Ricart",
        "email": "cristina.portales@uv.es",
        "phone": "+34 96 354 35 57",
        "office": "IRTIC / ETSE-UV — Campus de Burjassot",
        "department": "Departament d'Informàtica (IRTIC)",
        "tutoring": "Orari pubblicati su Aula Virtual a inizio semestre · appuntamento rapido via email",
        "directoryUrl": "https://www.uv.es/uvweb/universidad/es/directorio-1285845048380.html",
    },
    "FERNANDO MATEO JIMENEZ": {
        "name": "Fernando Mateo Jiménez",
        "email": "fernando.mateo@uv.es",
        "phone": "+34 96 354 34 22",
        "office": "Despatx 3.2.14 (Piano 2) — ETSE-UV (Burjassot)",
        "department": "Departament d'Enginyeria Electrònica",
        "tutoring": "Lunedì 09:00–12:00 (+ tutorías elettroniche via Aula Virtual / email)",
        "directoryUrl": "https://www.uv.es/uvweb/universidad/es/directorio-1285845048380.html",
    },
    "ISIDRE MARCH CHORDA": {
        "name": "Isidre March Chordà",
        "email": "isidre.march@uv.es",
        "phone": "+34 963 828 769",
        "office": "Despatx 1C06 (Piano 1) — Facultat d'Economia (Tarongers)",
        "department": "Direcció d'Empreses 'Juan José Renau Piqueras'",
        "tutoring": "Lunedì 09:00–10:30 (+ tutorías elettroniche)",
        "directoryUrl": "https://www.uv.es/uvweb/universidad/es/directorio-1285845048380.html",
    },
}

# Verified campus & classroom directory for Mappa UV
ROOMS_DIRECTORY: list[dict[str, Any]] = [
    {
        "room": "AULA S207 AULARI SUD",
        "shortRoom": "Aula S207",
        "building": "Aulari Sud — Campus dels Tarongers",
        "floor": "2° Piano (Ala Sud)",
        "campus": "Tarongers",
        "address": "Av. dels Tarongers, s/n, 46022 València",
        "lat": 39.4776,
        "lng": -0.3435,
        "transit": "Tram Linea 4 → fermata Tarongers – Ernest Lluch (2 min a piedi) · Bus EMT 9, 18, 29, 40, 71.",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=Aulari+Sud+Campus+dels+Tarongers+Universitat+de+Valencia",
        "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=Aulari+Sud+Universitat+de+Valencia&travelmode=transit",
        "courses": ["36517", "36510"],
    },
    {
        "room": "AULA INFORMÀTICA S102 (DUAL) AULARI SUD",
        "shortRoom": "Aula Informatica S102",
        "building": "Aulari Sud — Campus dels Tarongers",
        "floor": "1° Piano (Laboratorio Informatico)",
        "campus": "Tarongers",
        "address": "Av. dels Tarongers, s/n, 46022 València",
        "lat": 39.4776,
        "lng": -0.3435,
        "transit": "Tram Linea 4 → fermata Tarongers – Ernest Lluch (2 min a piedi).",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=Aulari+Sud+Campus+dels+Tarongers+Universitat+de+Valencia",
        "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=Aulari+Sud+Universitat+de+Valencia&travelmode=transit",
        "courses": ["36517"],
    },
    {
        "room": "AULA AE 4.3 E.T.S. D'ENGINYERIA",
        "shortRoom": "Aula AE 4.3",
        "building": "ETSE-UV — Blocco 4 (Aule)",
        "floor": "Blocco 4 · ETSE Burjassot",
        "campus": "Burjassot",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot",
        "lat": 39.5127,
        "lng": -0.4243,
        "transit": "Tram Linea 4 → fermata Vicent Andrés Estellés (5 min a piedi) oppure TVV · Bus EMT 63.",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=ETSE+Universitat+de+Valencia+Burjassot&travelmode=transit",
        "courses": ["36412"],
    },
    {
        "room": "LABORATORI LE 2.0.1 E.T.S. D'ENGINYERIA",
        "shortRoom": "Laboratorio LE 2.0.1",
        "building": "ETSE-UV — Blocco 2 (Laboratori Informatica)",
        "floor": "Piano Terra (2.0.1) · ETSE Burjassot",
        "campus": "Burjassot",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot",
        "lat": 39.5127,
        "lng": -0.4243,
        "transit": "Tram Linea 4 → Vicent Andrés Estellés (5 min a piedi) · Bus EMT 63.",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=ETSE+Universitat+de+Valencia+Burjassot&travelmode=transit",
        "courses": ["36412"],
    },
    {
        "room": "AULA AE 2.3 E.T.S. D'ENGINYERIA",
        "shortRoom": "Aula AE 2.3",
        "building": "ETSE-UV — Blocco 2 (Aule)",
        "floor": "Blocco 2 · ETSE Burjassot",
        "campus": "Burjassot",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot",
        "lat": 39.5127,
        "lng": -0.4243,
        "transit": "Tram Linea 4 da Tarongers (~30–35 min) → scendi a Vicent Andrés Estellés o TVV.",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=ETSE+Universitat+de+Valencia+Burjassot&travelmode=transit",
        "courses": ["36425"],
    },
    {
        "room": "AULA AE 2.1.2 E.T.S. D'ENGINYERIA",
        "shortRoom": "Aula AE 2.1.2 (Lab EN)",
        "building": "ETSE-UV — Blocco 2 (Piano 1)",
        "floor": "1° Piano (2.1.2) · ETSE Burjassot",
        "campus": "Burjassot",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot",
        "lat": 39.5127,
        "lng": -0.4243,
        "transit": "Tram Linea 4 → Vicent Andrés Estellés (5 min a piedi) · Bus EMT 63.",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=ETSE+Universitat+de+Valencia+Burjassot&travelmode=transit",
        "courses": ["36425"],
    },
]

COURSES_CONFIG: list[dict[str, Any]] = [
    {
        "code": "36517",
        "nameEn": "Sampling and Surveys",
        "nameIt": "Indagini Campionarie",
        "nameEs": "Muestreos y Encuestas",
        "shortDesc": "Campionamento da popolazioni finite (SRS, stratificato, cluster), stimatori Horvitz-Thompson e survey con coding pratico in R.",
        "ects": 6,
        "attending": True,
        "priority": "Priorità Massima",
        "priorityRank": 1,
        "color": "#0072B2",
        "colorSoft": "#EBF5FB",
        "colorBorder": "#90C8E8",
        "campus": "Tarongers",
        "campusFull": "Campus dels Tarongers — Facultat d'Economia (Aulari Sud)",
        "address": "Av. dels Tarongers, s/n, 46022 València",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=Aulari+Sud+Campus+dels+Tarongers+Universitat+de+Valencia",
        "degree": "Grado en Business Intelligence and Analytics (BIA)",
        "uvUrl": "https://www.uv.es/fatwirepub/Satellite/universitat/en/subjects-1285848977179.html?idA=36517&idT=1332;2027",
        "guidePdf": "https://www.uv.es/recursos/fatwirepub/guias/36517-ANG-2026-27.pdf",
        "subgroups": ["BI-T", "BI-I1"],
        "subgroupLabels": {
            "BI-T": "Teoria (Aula)",
            "BI-I1": "Pratica R (Valutazione Continua 40%)",
        },
        "continuousEvalSubgroups": ["BI-I1"],
        "continuousEvalNote": "Tutte le consegne pratiche (30% problemi + 40% coding in R) si svolgono IN PRESENZA durante il semestre.",
        "examSubgroup": "BI-T",
        "unipaMatch": "22733 — Indagini Campionarie e Sondaggi Demoscopici (6 CFU, voto)",
        "unipaSchede": [
            {
                "code": "22733",
                "title": "Indagini Campionarie e Sondaggi Demoscopici",
                "cfu": 6,
                "prof": "Prof.ssa Ornella Giambalvo (UniPa)",
                "pageUrl": "https://www.unipa.it/dipartimenti/seas/cds/statisticaperlanalisideidati2131/?template=responsive&pagina=insegnamento&idInsegnamento=186341&idDocente=158778&idCattedra=182546",
                "pdfUrl": "https://offertaformativa.unipa.it/offweb/schedaTrasparenza?lingua=ITA&oidCurrInsegnamento=186341",
                "summary": "Campionamento casuale semplice e stratificato (stima media, proporzione, totale, allocazione), questionario e raccolta dati (Excel/SAS). Nota: i link PDF UniPa si aprono dopo aver visitato la pagina dell'insegnamento.",
            }
        ],
        "software": ["R (RStudio)", "Stimatori su popolazioni finite"],
        "syllabus": [
            "Popolazione, lista di campionamento (frame), errore campionario, bias e mancata copertura",
            "Campionamento casuale, probabilità di inclusione, stimatori, non distorsione, MSE e IC",
            "Metodi generali: stimatore di Hansen-Hurwitz e Horvitz-Thompson",
            "Campionamento Casuale Semplice (SRS con e senza reimmissione) e stima varianze",
            "Campionamento Sistematico, Stratificato e a Grappoli (Cluster, ICC, Design Effect)",
            "Campionamento non probabilistico / pseudo-casuale (aree, random route, quote, snowball)",
            "Survey e questionario: fasi, domande, gestione non-risposte, qualità dati e report",
        ],
        "evaluation": {
            "summary": "30% Esame finale + 30% Problemi pratici in classe + 40% Esercizi pratici con R",
            "items": [
                {"weight": "30%", "label": "Esame teorico-pratico", "detail": "Ragionamento, formulazione e risoluzione dei quesiti proposti."},
                {"weight": "30%", "label": "Problemi pratici (in presenza)", "detail": "Attività di problem-solving consegnate durante il corso."},
                {"weight": "40%", "label": "Coding pratico in R (in presenza)", "detail": "Esercizi svolti al computer in Aula Informatica S102."},
            ],
            "warnings": [
                "Tutte le attività consegnabili (problemi + R) si svolgono IN PRESENZA.",
                "Il docente può chiedere una breve difesa orale delle consegne per verificarne l'autorialità.",
                "Ottimo vantaggio: il 70% del voto si costruisce con la pratica durante il semestre (e in R vai forte!).",
            ],
        },
        "tips": [
            "Unico docente (Prof. Joaquín Díaz Boils) per teoria e lab R: presentati a inizio febbraio con l'ITA UVdisability.",
            "Il giovedì finisci alle 14:30 ad Aulari Sud e (nei 13 giovedì con lezione ETSE) hai Data Visualisation alle 15:00 a Burjassot.",
            "Il venerdì finisci alle 10:30: hai 1 ora piena per Databases (6 venerdì) o 7 ore libere prima del lab inglese di Data Vis (7 venerdì).",
        ],
    },
    {
        "code": "36412",
        "nameEn": "Databases",
        "nameIt": "Basi di Dati",
        "nameEs": "Bases de datos",
        "shortDesc": "Modellazione Entità/Relazione, modello e algebra relazionale, SQL (DDL/DML), normalizzazione e laboratori pratici DBMS.",
        "ects": 6,
        "attending": True,
        "priority": "Priorità Alta",
        "priorityRank": 2,
        "color": "#009E73",
        "colorSoft": "#EAFAF4",
        "colorBorder": "#86D8C0",
        "campus": "Burjassot",
        "campusFull": "Campus de Burjassot-Paterna — ETSE-UV",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot (València)",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "degree": "Grado en Ciencia de Datos (ETSE-UV)",
        "uvUrl": "https://www.uv.es/fatwirepub/Satellite/universitat/en/subjects-1286031119225.html?idA=36412&idT=1406;2027",
        "guidePdf": "https://www.uv.es/recursos/fatwirepub/guias/36412-ANG-2026-27.pdf",
        "subgroups": ["A-T", "A-P", "A-L5"],
        "subgroupLabels": {
            "A-T": "Teoria (Aula)",
            "A-P": "Pratica in Aula (Continua 20%)",
            "A-L5": "Lab Informatico (Obbligatorio 30%)",
        },
        "continuousEvalSubgroups": ["A-L5", "A-P"],
        "continuousEvalNote": "I 7 laboratori A-L5 (30%, frequenza OBBLIGATORIA) e le attività in aula SE3 (20%) NON sono recuperabili in 2ª convocatòria!",
        "examSubgroup": "A-T",
        "unipaMatch": "01525 — Basi di Dati (6 CFU, voto)",
        "unipaSchede": [
            {
                "code": "01525",
                "title": "Basi di Dati (CdS 2131)",
                "cfu": 6,
                "prof": "Prof. Vincenzo Agate (2131) / Prof. Giampaolo Cervone (2467)",
                "pageUrl": "https://www.unipa.it/dipartimenti/seas/cds/statisticaperlanalisideidati2131/?pagina=insegnamenti",
                "pdfUrl": "https://offertaformativa.unipa.it/offweb/schedaTrasparenza?lingua=ITA&oidCurrInsegnamento=186333",
                "summary": "Modello relazionale, Algebra relazionale, SQL (DDL/DML, join, viste, query nidificate), progettazione concettuale E/R e traduzione logica.",
            }
        ],
        "software": ["SQL (DDL & DML)", "DBMS relazionale in laboratorio", "Modellazione E/R"],
        "syllabus": [
            "Sistemi informativi, architettura DBMS, progettazione concettuale, logica e fisica",
            "Modello Entità/Relazione (E/R) ed E/R esteso: entità, attributi, relazioni, vincoli, aggregazione",
            "Modello Relazionale e Algebra Relazionale",
            "Linguaggio SQL: Data Definition Language (DDL) e Data Manipulation Language (DML)",
            "Teoria della Normalizzazione (1NF, 2NF, 3NF, BCNF)",
            "Progettazione fisica: memorizzazione, transazioni, proprietà ACID e linguaggi di markup",
        ],
        "evaluation": {
            "summary": "50% Esame scritto (min. 5/10) + 30% Lab obbligatorio + 20% Valutazione continua",
            "items": [
                {"weight": "50%", "label": "Esame scritto finale (SE1)", "detail": "Unica prova finale teorico-pratica. Minimo obbligatorio: 5/10."},
                {"weight": "30%", "label": "Laboratorio A-L5 (SE2)", "detail": "7 sessioni in LAB LE 2.0.1. Frequenza OBBLIGATORIA. NON recuperabile."},
                {"weight": "20%", "label": "Valutazione continua (SE3)", "detail": "Domande/esercizi discussi in classe (individuali/team). NON recuperabile."},
            ],
            "warnings": [
                "Soglia minima 5/10 all'esame scritto finale (SE1).",
                "NON saltare i 7 laboratori del mercoledì (11:30–14:30): frequenza obbligatoria, 30% NON recuperabile!",
                "In 2ª convocatòria (29 giugno): esame scritto 70% (min. 5/10) + 30% già ottenuto in laboratorio (SE2).",
            ],
        },
        "tips": [
            "Stessa docente (Prof.ssa Ariadna Fuertes Seder) per teoria, pratica e laboratorio!",
            "Il mercoledì resti sempre a Burjassot: 09:00–11:00 (AE 4.3) e poi 11:30–14:30 (LE 2.0.1) nelle 7 giornate di lab.",
            "Le date ETSE non sono fisse ogni settimana: controlla la griglia settimanale per i venerdì liberi.",
        ],
    },
    {
        "code": "36425",
        "nameEn": "Data Visualisation",
        "nameIt": "Visualizzazione dei Dati",
        "nameEs": "Visualización de datos",
        "shortDesc": "Grafici avanzati Python (Matplotlib/Seaborn) e R (ggplot2), mappe geospaziali (QGIS), dashboard interattive (Plotly/Dash/Shiny) e grafi.",
        "ects": 6,
        "attending": True,
        "priority": "Idoneità (2 materie UniPa)",
        "priorityRank": 3,
        "color": "#D55E00",
        "colorSoft": "#FEF2EA",
        "colorBorder": "#F2B082",
        "campus": "Burjassot",
        "campusFull": "Campus de Burjassot-Paterna — ETSE-UV",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot (València)",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "degree": "Grado en Ciencia de Datos (ETSE-UV)",
        "uvUrl": "https://www.uv.es/fatwirepub/Satellite/universitat/en/subjects-1286031119225.html?idA=36425&idT=1406;2027",
        "guidePdf": "https://www.uv.es/recursos/fatwirepub/guias/36425-ANG-2026-27.pdf",
        "subgroups": ["A-T", "A-P", "A-L1"],
        "subgroupLabels": {
            "A-T": "Teoria (Aula)",
            "A-P": "Pratica in Aula",
            "A-L1": "Lab INGLESE (Continua + Mini-progetti)",
        },
        "continuousEvalSubgroups": ["A-L1", "A-P"],
        "continuousEvalNote": "I 7 lab A-L1 (in INGLESE!) + mini-progetti geospaziali/dashboard (20%) + pre-lab (5%) + esercizi (15%) = 40% NON recuperabile!",
        "examSubgroup": "A-T",
        "unipaMatch": "21916 Lab. Data Visualization + 21917 Lab. Comunicazione Tecnico Scientifica (3+3 CFU, solo idoneità!)",
        "unipaSchede": [
            {
                "code": "21916",
                "title": "Laboratorio di Data Visualization",
                "cfu": 3,
                "prof": "Prof.ssa Mariangela Sciandra (UniPa)",
                "pageUrl": "https://www.unipa.it/dipartimenti/seas/cds/statisticaperlanalisideidati2131/?template=responsive&pagina=insegnamento&idInsegnamento=186335&idDocente=161611&idCattedra=182541",
                "pdfUrl": "https://offertaformativa.unipa.it/offweb/schedaTrasparenza?lingua=ITA&oidCurrInsegnamento=186335",
                "summary": "Esplorazione e rappresentazione grafica dei dati con R (ggplot2) e Tableau Public, rilevazione distorsioni grafiche. Valutazione: Idoneità (senza voto in 30esimi).",
            },
            {
                "code": "21917",
                "title": "Laboratorio di Comunicazione Tecnico Scientifica",
                "cfu": 3,
                "prof": "Prof. Giovanni Boscaino (UniPa)",
                "pageUrl": "https://www.unipa.it/dipartimenti/seas/cds/statisticaperlanalisideidati2131/?template=responsive&pagina=insegnamento&idInsegnamento=186309&idDocente=161740&idCattedra=182517",
                "pdfUrl": "https://offertaformativa.unipa.it/offweb/schedaTrasparenza?lingua=ITA&oidCurrInsegnamento=186309",
                "summary": "Comunicazione scientifica scritta (report strutturati) e orale (presentazioni efficaci). Valutazione: Idoneità (senza voto in 30esimi).",
            },
        ],
        "software": ["Python (Pandas, Matplotlib, Seaborn, Plotly, Dash)", "R (ggplot2, Shiny)", "QGIS"],
        "syllabus": [
            "Percezione del colore, simbologia, estetica della visualizzazione e open data",
            "Grafici multivariati, dati testuali, serie storiche e dati spaziali",
            "Grafici avanzati in Python (Matplotlib, Seaborn) e R (ggplot2)",
            "Dati geospaziali: proiezioni, QGIS, buffer/overlay/interpolazione, mappe in Python e R",
            "Dashboard interattive: Plotly, Dash (Python) e Shiny (R)",
            "Visualizzazione grafi e reti (cammino minimo / Dijkstra) in Python e R",
            "7 Laboratori pratici guidati in INGLESE (Pandas, Matplotlib/Seaborn, ggplot2, QGIS, Spaziale, Dash, Shiny)",
        ],
        "evaluation": {
            "summary": "60% Prove SE1 (min. 4/10) + 25% Mini-progetti/prelab SE2 + 15% Continua SE3",
            "items": [
                {"weight": "50%", "label": "Test individuali di teoria (SE1-1)", "detail": "Minimo 4/10 richiesto."},
                {"weight": "10%", "label": "Test & consegne lab (SE1-2)", "detail": "Minimo 4/10 richiesto."},
                {"weight": "20%", "label": "Mini-progetti (SE2-1)", "detail": "1–2 mini-progetti geospaziali/dashboard. NON recuperabile (0 se mancante)."},
                {"weight": "5%", "label": "Test pre-laboratorio (SE2-2)", "detail": "Quiz pre-lab. NON recuperabile."},
                {"weight": "15%", "label": "Valutazione continua (SE3)", "detail": "1% frequenza + 14% esercizi proposti. NON recuperabile."},
            ],
            "warnings": [
                "A Palermo ti convalida 2 idoneità senza incidere sulla media: ti basta raggiungere il 5/10 complessivo (min. 4/10 in SE1)!",
                "Consegna sempre i mini-progetti (20% NON recuperabile) per blindare il 5 senza stress.",
                "Il tuo laboratorio A-L1 del venerdì (17:30–20:30) è interamente in INGLESE con la Prof.ssa Cristina Portalés Ricart!",
            ],
        },
        "tips": [
            "Avvisa fin dalla prima lezione Prof.ssa Portalés / Prof. Mateo del cambio campus stretto del giovedì (14:30 Tarongers → 15:00 Burjassot).",
            "I 7 laboratori A-L1 in inglese (venerdì 17:30–20:30) non si sovrappongono mai con Databases!",
        ],
    },
    {
        "code": "36510",
        "nameEn": "Digital Business Creation",
        "nameIt": "Creazione di Imprese Digitali",
        "nameEs": "Creación de Empresas Digitales",
        "shortDesc": "NON FREQUENTATA — Tenuta in matricola unicamente per rispettare la quota 50% Facultat d'Economia nel Learning Agreement.",
        "ects": 6,
        "attending": False,
        "priority": "NON FREQUENTATA — Solo LA",
        "priorityRank": 4,
        "color": "#64748B",
        "colorSoft": "#F1F5F9",
        "colorBorder": "#CBD5E1",
        "campus": "Tarongers",
        "campusFull": "Campus dels Tarongers — Facultat d'Economia (Aulari Sud)",
        "address": "Av. dels Tarongers, s/n, 46022 València",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=Aulari+Sud+Campus+dels+Tarongers+Universitat+de+Valencia",
        "degree": "Grado en Business Intelligence and Analytics (BIA)",
        "uvUrl": "https://www.uv.es/fatwirepub/Satellite/universitat/en/subjects-1285848977179.html?idA=36510&idT=1332;2027",
        "guidePdf": "https://www.uv.es/recursos/fatwirepub/guias/36510-ANG-2026-27.pdf",
        "subgroups": ["BI-I", "BI-T"],
        "subgroupLabels": {
            "BI-I": "Pratica Informatica (Solo LA)",
            "BI-T": "Teoria (Solo LA)",
        },
        "continuousEvalSubgroups": [],
        "continuousEvalNote": "Non frequentata — inserita solo per approvazione Learning Agreement.",
        "examSubgroup": "BI-T",
        "unipaMatch": "Nessun obbligo di sostenimento (slot 12339 a scelta libera — copribile con Summer School o a Palermo)",
        "unipaSchede": [
            {
                "code": "12339",
                "title": "Gruppo Attività a Scelta dello Studente II (TAF D)",
                "cfu": 6,
                "prof": "Slot libero TAF D (UniPa)",
                "pageUrl": "https://www.unipa.it/dipartimenti/seas/cds/statisticaperlanalisideidati2131/altre-attivit/",
                "pdfUrl": "https://offertaformativa.unipa.it/offweb/reports?report=manifesto.pdf&oidCurriculum=23048&lingua=ITA",
                "summary": "Contenitore a scelta libera (6 CFU). Puoi non sostenere 36510 a València e coprire i 6 CFU a scelta con la Summer School o a Palermo.",
            }
        ],
        "software": ["Business Model Canvas", "Innogene"],
        "syllabus": [
            "Imprenditorialità, startup e digitalizzazione aziendale",
            "Design Thinking, Business Model Canvas e Lean Startup",
            "Business plan per progetti digitali e pitching",
            "Finanziamento startup, incubatori ed ecosistema imprenditoriale",
        ],
        "evaluation": {
            "summary": "NON FREQUENTATA (solo per LA) — Progetto di gruppo + visite obbligatorie",
            "items": [
                {"weight": "100%", "label": "Business Plan di gruppo + attività/visite obbligatorie", "detail": "Nascosta di default in tutta l'app."},
            ],
            "warnings": [
                "Esclusa di default da Home, Orari, Esami e .ics.",
                "Puoi riattivarla temporaneamente da Impostazioni (⚙) se ti serve consultarla.",
            ],
        },
        "tips": [
            "Resta in matricola solo per mantenere il 50% di crediti in Facultat d'Economia (12/24 ECTS).",
        ],
    },
]


def fetch_url(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; ErasmusValenciaPlanner/2.0)",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        return raw.decode(charset, errors="replace")


def strip_tags(text: str) -> str:
    cleaned = re.sub(r"<[^>]+>", " ", text)
    cleaned = html_lib.unescape(cleaned).replace("\xa0", " ")
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_lang(raw: str) -> tuple[str, str]:
    low = raw.lower()
    if "angl" in low or "engl" in low or "ingl" in low:
        return ("EN", "Inglese")
    if "castell" in low or "span" in low or "espa" in low:
        return ("ES", "Spagnolo")
    if "valenc" in low or "catal" in low:
        return ("VAL", "Valenciano")
    return ("ES", raw or "Spagnolo")


def day_to_it(day_str: str) -> str:
    wd = WEEKDAY_MAP.get(day_str.strip().lower())
    return WEEKDAY_IT[wd] if wd is not None else day_str


def parse_dmy(s: str) -> dt.date:
    d, m, y = map(int, s.strip().split("/"))
    return dt.date(y, m, d)


def parse_professors(page_html: str, target_subgroups: set[str]) -> dict[str, list[str]]:
    profs: dict[str, list[str]] = {sg: [] for sg in target_subgroups}
    m = re.search(r'<table[^>]*class="[^"]*tabla-subgrupos[^"]*"[^>]*>(.*?)</table>', page_html, re.S | re.I)
    if not m:
        return profs
    chunks = re.split(r"<tr[^>]*>", m.group(1), flags=re.I)
    for chunk in chunks:
        tds = re.findall(r"<td[^>]*>(.*?)</td>", chunk, re.S | re.I)
        if len(tds) >= 2:
            raw_name = strip_tags(tds[0]).upper()
            pretty_name = PROFESSORS_DIRECTORY.get(raw_name, {}).get("name") or raw_name.title()
            subgroup = strip_tags(tds[1]).upper()
            if subgroup in target_subgroups and pretty_name:
                if pretty_name not in profs[subgroup]:
                    profs[subgroup].append(pretty_name)
    return profs


def build_prof_contacts(profs_by_sg: dict[str, list[str]]) -> list[dict[str, Any]]:
    by_name: dict[str, dict[str, Any]] = {}
    for sg, names in profs_by_sg.items():
        for name in names:
            key = name.upper()
            # normalize accented lookup
            norm_key = (
                key.replace("Í", "I").replace("Ó", "O").replace("É", "E")
                .replace("Á", "A").replace("Ú", "U").replace("À", "A")
            )
            info = PROFESSORS_DIRECTORY.get(norm_key, {})
            if name not in by_name:
                by_name[name] = {
                    "name": info.get("name", name),
                    "email": info.get("email", ""),
                    "phone": info.get("phone", ""),
                    "office": info.get("office", "Vedi scheda UV"),
                    "department": info.get("department", ""),
                    "tutoring": info.get("tutoring", "Verifica su Aula Virtual o contatta via email"),
                    "directoryUrl": info.get("directoryUrl", "https://www.uv.es/uvweb/universidad/es/directorio-1285845048380.html"),
                    "subgroups": [],
                }
            if sg not in by_name[name]["subgroups"]:
                by_name[name]["subgroups"].append(sg)
    return list(by_name.values())


def parse_exams(page_html: str, course_cfg: dict[str, Any]) -> list[dict[str, Any]]:
    exams: list[dict[str, Any]] = []
    tables = re.findall(r'<table[^>]*class="[^"]*tabla-examenes[^"]*"[^>]*>(.*?)</table>', page_html, re.S | re.I)
    for tbl in tables:
        if "Examinations" not in tbl and "convocat" not in tbl.lower():
            continue
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", tbl, re.S | re.I):
            tds = [strip_tags(x) for x in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S | re.I)]
            if len(tds) < 3:
                continue
            call_raw, subgroup_raw, dt_raw = tds[0], tds[1], tds[2]
            sg_m = re.search(r"Subgroup\s+([A-Z0-9\-]+)", subgroup_raw, re.I)
            sg = sg_m.group(1).upper() if sg_m else subgroup_raw.upper()
            if course_cfg["examSubgroup"] and sg != course_cfg["examSubgroup"]:
                continue
            dtm = re.search(r"(\d{2}/\d{2}/\d{4})\s+(\d{2}:\d{2})", dt_raw)
            if not dtm:
                continue
            d_obj = parse_dmy(dtm.group(1))
            call_num = 1 if ("primera" in call_raw.lower() or "1" in call_raw) else 2
            exams.append(
                {
                    "id": f"exam-{course_cfg['code']}-c{call_num}",
                    "courseCode": course_cfg["code"],
                    "call": call_num,
                    "callLabel": "1ª Convocatòria" if call_num == 1 else "2ª Convocatòria",
                    "callRaw": call_raw,
                    "subgroup": sg,
                    "date": d_obj.isoformat(),
                    "start": dtm.group(2),
                    "end": "",
                    "campus": course_cfg["campus"],
                    "location": course_cfg["campusFull"],
                    "attending": course_cfg["attending"],
                }
            )
    exams.sort(key=lambda e: (e["date"], e["start"]))
    return exams


def parse_class_time(page_html: str) -> dict[str, str]:
    res = {"startDate": "", "endDate": ""}
    for tbl in re.findall(r'<table[^>]*class="[^"]*tabla-examenes[^"]*"[^>]*>(.*?)</table>', page_html, re.S | re.I):
        if "Class time" not in tbl:
            continue
        ms = re.search(r"Start date\s*</td>\s*<td[^>]*>\s*(\d{2}/\d{2}/\d{4})", tbl, re.I)
        me = re.search(r"End date\s*</td>\s*<td[^>]*>\s*(\d{2}/\d{2}/\d{4})", tbl, re.I)
        if ms:
            res["startDate"] = parse_dmy(ms.group(1)).isoformat()
        if me:
            res["endDate"] = parse_dmy(me.group(1)).isoformat()
    return res


def parse_sessions(
    page_html: str,
    course_cfg: dict[str, Any],
    profs_by_sg: dict[str, list[str]],
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    sessions: list[dict[str, Any]] = []
    sg_summary: dict[str, dict[str, Any]] = {}
    enrolled = set(course_cfg["subgroups"])
    ce_sgs = set(course_cfg.get("continuousEvalSubgroups", []))

    li_pattern = re.compile(r'<li[^>]*class="[^"]*subgrup-([A-Za-z0-9\-]+)[^"]*"[^>]*>(.*?)</li>', re.S | re.I)
    seen_keys: set[tuple[str, str, str, str, str]] = set()

    for m in li_pattern.finditer(page_html):
        sg = m.group(1).upper()
        if sg not in enrolled:
            continue
        info_m = re.search(r'<div[^>]*class="[^"]*info-asignatura-app[^"]*"[^>]*>(.*?)</div>', m.group(2), re.S | re.I)
        if not info_m:
            continue
        spans = [strip_tags(s) for s in re.findall(r"<span[^>]*>(.*?)</span>", info_m.group(1), re.S | re.I)]
        lang_raw = next((sp for sp in spans if sp and not sp.startswith(("Franja:", "Days:", "Start:", "Finish:", "Place:"))), "")
        lang_code, lang_it = normalize_lang(lang_raw)

        blocks: list[dict[str, str]] = []
        curr: dict[str, str] = {}
        for sp in spans:
            if sp.startswith("Franja:"):
                if curr.get("franja"):
                    blocks.append(curr)
                    curr = {}
                curr["franja"] = sp.split("Franja:", 1)[1].strip()
            elif sp.startswith("Days:"):
                curr["day"] = sp.split("Days:", 1)[1].strip()
            elif sp.startswith("Start:"):
                curr["start"] = sp.split("Start:", 1)[1].strip()
            elif sp.startswith("Finish:"):
                curr["finish"] = sp.split("Finish:", 1)[1].strip()
            elif sp.startswith("Place:"):
                curr["place"] = sp.split("Place:", 1)[1].strip()
        if curr.get("franja"):
            blocks.append(curr)

        rooms_set: set[str] = set()
        slots_set: set[str] = set()
        count_sg = 0

        for blk in blocks:
            franja = blk.get("franja", "")
            day_str = blk.get("day", "")
            start_t = blk.get("start", "")
            end_t = blk.get("finish", "")
            room = blk.get("place", "").strip()
            if room:
                rooms_set.add(room)
            if day_str and start_t and end_t:
                slots_set.add(f"{day_to_it(day_str)} {start_t}–{end_t}")

            fm = re.match(r"(\d{2}/\d{2}/\d{4})\s*-\s*(\d{2}/\d{2}/\d{4})", franja)
            if not fm:
                continue
            d_start = parse_dmy(fm.group(1))
            d_end = parse_dmy(fm.group(2))

            dates: list[dt.date] = []
            if d_start == d_end:
                dates.append(d_start)
            else:
                target_wd = WEEKDAY_MAP.get(day_str.lower())
                cur_d = d_start
                while cur_d <= d_end:
                    if (target_wd is None or cur_d.weekday() == target_wd) and cur_d.isoformat() not in NO_CLASS_DATES:
                        dates.append(cur_d)
                    cur_d += dt.timedelta(days=1)

            for d_obj in dates:
                iso = d_obj.isoformat()
                key = (course_cfg["code"], sg, iso, start_t, end_t)
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                count_sg += 1
                sessions.append(
                    {
                        "id": f"cls-{course_cfg['code']}-{sg}-{iso}-{start_t.replace(':','')}",
                        "type": "class",
                        "courseCode": course_cfg["code"],
                        "subgroup": sg,
                        "subgroupLabel": course_cfg["subgroupLabels"].get(sg, sg),
                        "isContinuousEval": sg in ce_sgs,
                        "date": iso,
                        "weekday": d_obj.weekday(),
                        "start": start_t,
                        "end": end_t,
                        "room": room or "Da definire su UV",
                        "campus": course_cfg["campus"],
                        "langCode": lang_code,
                        "lang": lang_it,
                        "professors": profs_by_sg.get(sg, []),
                        "attending": course_cfg["attending"],
                    }
                )

        sg_summary[sg] = {
            "subgroup": sg,
            "label": course_cfg["subgroupLabels"].get(sg, sg),
            "isContinuousEval": sg in ce_sgs,
            "langCode": lang_code,
            "lang": lang_it,
            "rooms": sorted(rooms_set),
            "slots": sorted(slots_set),
            "professors": profs_by_sg.get(sg, []),
            "sessionCount": count_sg,
        }

    sessions.sort(key=lambda s: (s["date"], s["start"], s["courseCode"]))
    return sessions, sg_summary


def detect_transfers(sessions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_day: dict[str, list[dict[str, Any]]] = {}
    for s in sessions:
        if s["attending"]:
            by_day.setdefault(s["date"], []).append(s)

    def to_min(hhmm: str) -> int:
        h, m = map(int, hhmm.split(":"))
        return h * 60 + m

    transfers: list[dict[str, Any]] = []
    for date_str, evs in sorted(by_day.items()):
        evs.sort(key=lambda x: x["start"])
        for a, b in zip(evs, evs[1:]):
            if a["campus"] != b["campus"]:
                gap = to_min(b["start"]) - to_min(a["end"])
                transfers.append(
                    {
                        "date": date_str,
                        "fromCourse": a["courseCode"],
                        "fromCampus": a["campus"],
                        "fromEnd": a["end"],
                        "toCourse": b["courseCode"],
                        "toCampus": b["campus"],
                        "toStart": b["start"],
                        "gapMinutes": gap,
                        "severity": "tight" if gap < 45 else "ok",
                    }
                )
    return transfers


def parse_event_issue(issue: dict[str, Any]) -> dict[str, Any] | None:
    """Parse a public GitHub issue starting with [EVENTO] into a shared event object."""
    if issue.get("pull_request"):
        return None
    title_raw = (issue.get("title") or "").strip()
    labels = [l.get("name", "").lower() for l in (issue.get("labels") or [])]
    if not title_raw.upper().startswith("[EVENTO]") and "evento" not in labels:
        return None

    body = issue.get("body") or ""

    def field(name: str) -> str:
        m = re.search(rf"^{name}\s*:\s*(.+)$", body, re.M | re.I)
        return m.group(1).strip() if m else ""

    clean_title = re.sub(r"^\[EVENTO\]\s*", "", title_raw, flags=re.I).strip()
    start_date = field("start") or field("data") or ""
    end_date = field("end") or field("fine") or start_date
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", start_date):
        dm = re.search(r"(\d{4}-\d{2}-\d{2})", title_raw + " " + body)
        if not dm:
            return None
        start_date = dm.group(1)
        end_date = start_date
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", end_date):
        end_date = start_date

    return {
        "id": f"gh-{issue['number']}",
        "issueNumber": issue["number"],
        "issueUrl": issue.get("html_url", ""),
        "title": field("title") or clean_title,
        "category": field("category") or "amici",
        "who": field("who") or (issue.get("user") or {}).get("login", ""),
        "startDate": start_date,
        "endDate": end_date,
        "startTime": field("startTime") or "",
        "endTime": field("endTime") or "",
        "location": field("location") or "",
        "notes": field("notes") or "",
        "source": "github",
    }


def fetch_github_events() -> list[dict[str, Any]]:
    url = f"https://api.github.com/repos/{GITHUB_REPO}/issues?state=open&per_page=100"
    try:
        raw = fetch_url(url)
        issues = json.loads(raw)
        events = []
        for iss in issues:
            ev = parse_event_issue(iss)
            if ev:
                events.append(ev)
        events.sort(key=lambda e: (e["startDate"], e.get("startTime", "")))
        return events
    except Exception as exc:
        print(f"WARN: could not fetch GitHub shared events ({exc}); keeping empty list.", file=sys.stderr)
        return []


def build_payload() -> tuple[dict[str, Any], list[dict[str, Any]]]:
    all_sessions: list[dict[str, Any]] = []
    all_exams: list[dict[str, Any]] = []
    courses_out: list[dict[str, Any]] = []

    for cfg in COURSES_CONFIG:
        print(f"Fetching UV live page for {cfg['code']} ({cfg['nameEn']})...", flush=True)
        page_html = fetch_url(cfg["uvUrl"])
        profs_by_sg = parse_professors(page_html, set(cfg["subgroups"]))
        class_time = parse_class_time(page_html)
        sessions, sg_summary = parse_sessions(page_html, cfg, profs_by_sg)
        exams = parse_exams(page_html, cfg)

        all_sessions.extend(sessions)
        all_exams.extend(exams)

        all_profs: list[str] = []
        for sg in cfg["subgroups"]:
            for p in profs_by_sg.get(sg, []):
                if p not in all_profs:
                    all_profs.append(p)

        courses_out.append(
            {
                **cfg,
                "classTime": class_time,
                "professors": all_profs,
                "professorContacts": build_prof_contacts(profs_by_sg),
                "subgroupDetails": [sg_summary[sg] for sg in cfg["subgroups"] if sg in sg_summary],
                "sessionCount": len(sessions),
                "exams": exams,
            }
        )

    all_sessions.sort(key=lambda s: (s["date"], s["start"], s["courseCode"]))
    all_exams.sort(key=lambda e: (e["date"], e["start"], e["courseCode"]))
    transfers = detect_transfers(all_sessions)
    shared_events = fetch_github_events()

    now_utc = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    payload = {
        "meta": {
            "student": "Fabio Andreassi",
            "unipaId": "0799449",
            "uvExp": "3146",
            "uvNif": "M95319798",
            "uvPlan": "1832 — Movilidad entrante Facultat d'Economia",
            "githubRepo": GITHUB_REPO,
            "officialCalendarUrl": "https://www.uv.es/uvweb/economia/es/estudios-grado-/grado-/calendario-academico/calendario-facultad-economia-1285848529241.html",
            "aulaVirtualUrl": "https://aulavirtual.uv.es/",
            "academicYear": "2026-27",
            "semester": "2° Quadrimestre (Spring 2027)",
            "termStart": "2027-02-01",
            "classesEnd": "2027-05-21",
            "erasmusEnd": "2027-07-02",
            "generatedAt": now_utc,
            "source": "Universitat de València — Live Official Endpoints",
        },
        "courses": courses_out,
        "rooms": ROOMS_DIRECTORY,
        "sessions": all_sessions,
        "exams": all_exams,
        "holidays": HOLIDAYS,
        "milestones": MILESTONES,
        "transfers": transfers,
        "sharedEvents": shared_events,
    }
    return payload, shared_events


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    payload, shared_events = build_payload()

    active_sessions = [s for s in payload["sessions"] if s["attending"]]
    tight = [t for t in payload["transfers"] if t["severity"] == "tight"]
    print(
        f"OK: {len(payload['courses'])} courses | "
        f"{len(active_sessions)} active sessions | {len(payload['exams'])} exams | "
        f"{len(tight)} tight Thursdays | {len(shared_events)} shared events"
    )

    if len(active_sessions) < 40 or len(payload["exams"]) < 6:
        print("ERROR: Unexpectedly low parsed counts — aborting overwrite.", file=sys.stderr)
        return 1

    json_text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    events_text = json.dumps(shared_events, ensure_ascii=False, indent=2) + "\n"
    JSON_OUT.write_text(json_text, encoding="utf-8")
    EVENTS_OUT.write_text(events_text, encoding="utf-8")
    JS_OUT.write_text(
        "// Auto-generated offline fallback snapshot from scripts/fetch_uv_data.py\n"
        f"window.UV_FALLBACK_DATA = {json_text.strip()};\n",
        encoding="utf-8",
    )
    print(f"Wrote {JSON_OUT}, {EVENTS_OUT}, and {JS_OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
