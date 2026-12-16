#!/usr/bin/env python3
"""
Fetch live 2026-27 course schedules, rooms, professors, and exam dates
directly from Universitat de València (UV) official public endpoints.

Uses ONLY Python 3 standard library so it runs effortlessly locally and
inside GitHub Actions with zero pip dependencies.
"""

from __future__ import annotations

import datetime as dt
import html as html_lib
import json
import os
import re
import sys
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
JSON_OUT = DATA_DIR / "schedule.json"
JS_OUT = DATA_DIR / "fallback-data.js"

# Official UV Academic Calendar 2026-27 (Facultat d'Economia & UV General)
# Verified directly against the official UV 2026-27 calendar PDF.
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
        "notes": "Sessione di benvenuto specifica della tua facoltà di accoglienza (BIA / Economia).",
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
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
    "lunes": 0,
    "martes": 1,
    "miércoles": 2,
    "miercoles": 2,
    "jueves": 3,
    "viernes": 4,
    "sábado": 5,
    "sabado": 5,
    "domingo": 6,
    "dilluns": 0,
    "dimarts": 1,
    "dimecres": 2,
    "dijous": 3,
    "divendres": 4,
    "dissabte": 5,
    "diumenge": 6,
}

# Verified course definitions & official 2026-27 Guías Docentes metadata
COURSES_CONFIG: list[dict[str, Any]] = [
    {
        "code": "36517",
        "nameEn": "Sampling and Surveys",
        "nameIt": "Indagini Campionarie",
        "nameEs": "Muestreos y Encuestas",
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
            "BI-I1": "Pratica Informatica (R)",
        },
        "examSubgroup": "BI-T",
        "unipaMatch": "22733 — Indagini Campionarie (6 CFU, esame con voto)",
        "software": ["R (RStudio)", "Calcolo statistico per popolazioni finite"],
        "syllabus": [
            "Concetti base: popolazione, lista di campionamento (frame), errore campionario, bias e mancata copertura",
            "Campionamento casuale, probabilità di inclusione, stimatori, non distorsione, MSE e intervalli di confidenza",
            "Metodi generali di selezione: stimatore di Hansen-Hurwitz e stimatore di Horvitz-Thompson",
            "Campionamento Casuale Semplice (SRS con e senza reimmissione) e stima delle varianze",
            "Campionamento Sistematico, Stratificato (allocazione e stima varianze) e a Grappoli (Cluster, ICC, Design Effect)",
            "Campionamento non probabilistico / pseudo-casuale (per aree, random route, quote, snowball)",
            "Indagini tramite questionario: fasi della survey, progettazione domande, gestione non-risposte, qualità dati e report",
        ],
        "evaluation": {
            "summary": "30% Esame finale + 30% Problemi pratici in classe + 40% Esercizi pratici con R",
            "items": [
                {"weight": "30%", "label": "Esame teorico-pratico", "detail": "Ragionamento, formulazione e risoluzione dei quesiti proposti."},
                {"weight": "30%", "label": "Attività pratiche (problem-solving)", "detail": "Consegne svolte in presenza durante il semestre."},
                {"weight": "40%", "label": "Esercizi pratici in R", "detail": "Coding in R svolto in presenza (aula informatica)."},
            ],
            "warnings": [
                "Tutte le attività consegnabili (problemi + codice R) si svolgono IN PRESENZA.",
                "Il docente può richiedere una breve difesa o spiegazione orale di alcune consegne per verificarne l'autorialità.",
                "Ottimo vantaggio per te: lavori già molto bene in R e il 70% del voto si costruisce con la pratica durante il semestre!",
            ],
        },
        "tips": [
            "Unico docente (Prof. Joaquín Díaz Boils) sia per teoria (gio) sia per laboratorio R (ven): presentati subito a inizio febbraio e accenna alla certificazione dislessia (UVdisability) e alla possibilità di svolgere verifiche/esami in inglese se ti aiuta.",
            "Il giovedì finisci alle 14:30 ad Aulari Sud e (nei 13 giovedì con lezione ETSE) hai Data Visualisation alle 15:00 a Burjassot: tieni d'occhio gli avvisi arancioni nel calendario!",
            "Il venerdì finisci alle 10:30 ad Aulari Sud e hai Databases alle 11:30 a Burjassot (solo in alcune date specifiche): hai 1 ora piena, perfetta per il Tram L4!",
        ],
    },
    {
        "code": "36412",
        "nameEn": "Databases",
        "nameIt": "Basi di Dati",
        "nameEs": "Bases de datos",
        "ects": 6,
        "attending": True,
        "priority": "Priorità Alta",
        "priorityRank": 2,
        "color": "#009E73",
        "colorSoft": "#EAFAF4",
        "colorBorder": "#86D8C0",
        "campus": "Burjassot",
        "campusFull": "Campus de Burjassot-Paterna — ETSE-UV (Escola Tècnica Superior d'Enginyeria)",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot (València)",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "degree": "Grado en Ciencia de Datos (ETSE-UV)",
        "uvUrl": "https://www.uv.es/fatwirepub/Satellite/universitat/en/subjects-1286031119225.html?idA=36412&idT=1406;2027",
        "guidePdf": "https://www.uv.es/recursos/fatwirepub/guias/36412-ANG-2026-27.pdf",
        "subgroups": ["A-T", "A-P", "A-L5"],
        "subgroupLabels": {
            "A-T": "Teoria (Aula)",
            "A-P": "Pratica in Aula",
            "A-L5": "Laboratorio Informatico",
        },
        "examSubgroup": "A-T",
        "unipaMatch": "01525 — Basi di Dati (6 CFU, esame con voto)",
        "software": ["SQL (DDL & DML)", "DBMS relazionale (es. Oracle / PostgreSQL / MySQL in lab)", "Modellazione E/R"],
        "syllabus": [
            "Introduzione: sistemi informativi, architettura DBMS, progettazione concettuale, logica e fisica",
            "Modello Entità/Relazione (E/R) ed E/R esteso: entità, attributi, relazioni, vincoli e aggregazione",
            "Modello Relazionale e Algebra Relazionale",
            "Linguaggio SQL: Data Definition Language (DDL) e Data Manipulation Language (DML)",
            "Teoria della Normalizzazione per la progettazione di database relazionali (1NF, 2NF, 3NF, BCNF)",
            "Progettazione fisica: strutture di memorizzazione, transazioni, proprietà ACID e linguaggi di markup",
        ],
        "evaluation": {
            "summary": "50% Esame scritto finale (min. 5/10) + 30% Laboratorio obbligatorio + 20% Valutazione continua",
            "items": [
                {"weight": "50%", "label": "Esame scritto finale (SE1)", "detail": "Unica prova teorico-pratica finale. Soglia minima obbligatoria: 5/10."},
                {"weight": "30%", "label": "Laboratorio informatico (SE2)", "detail": "Esercizi al computer in aula LE 2.0.1. Frequenza obbligatoria (salvo assenza giustificata). NON recuperabile."},
                {"weight": "20%", "label": "Valutazione continua (SE3)", "detail": "Domande, esercizi e discussioni in classe (individuali/gruppo). NON recuperabile."},
            ],
            "warnings": [
                "Soglia minima all'esame scritto (SE1): almeno 5 su 10 per superare il corso.",
                "I 7 laboratori del mercoledì (A-L5, 11:30–14:30) hanno frequenza OBBLIGATORIA e valgono il 30% NON recuperabile!",
                "In 2ª convocatòria (29 giugno), l'esame scritto vale il 70% (min. 5/10) + il 30% già acquisito in laboratorio (SE2).",
            ],
        },
        "tips": [
            "Super comodo: hai la stessa docente (Prof.ssa Ariadna Fuertes Seder) per Teoria (A-T), Pratica (A-P) e Laboratorio (A-L5)!",
            "Le lezioni ETSE NON sono ogni settimana fissa: segui esattamente le date nel calendario (alcuni venerdì non c'è lezione, e i laboratori sono 7 mercoledì mirati subito dopo la teoria delle 09:00–11:00).",
            "Il mercoledì fai tutto a Burjassot senza spostarti di campus: 09:00–11:00 (AULA AE 4.3) e poi 11:30–14:30 (LAB LE 2.0.1) nelle 7 giornate di laboratorio.",
        ],
    },
    {
        "code": "36425",
        "nameEn": "Data Visualisation",
        "nameIt": "Visualizzazione dei Dati",
        "nameEs": "Visualización de datos",
        "ects": 6,
        "attending": True,
        "priority": "Idoneità (2 materie UniPa)",
        "priorityRank": 3,
        "color": "#D55E00",
        "colorSoft": "#FEF2EA",
        "colorBorder": "#F2B082",
        "campus": "Burjassot",
        "campusFull": "Campus de Burjassot-Paterna — ETSE-UV (Escola Tècnica Superior d'Enginyeria)",
        "address": "Av. de la Universitat, s/n, 46100 Burjassot (València)",
        "mapsUrl": "https://www.google.com/maps/search/?api=1&query=ETSE+Universitat+de+Valencia+Burjassot",
        "degree": "Grado en Ciencia de Datos (ETSE-UV)",
        "uvUrl": "https://www.uv.es/fatwirepub/Satellite/universitat/en/subjects-1286031119225.html?idA=36425&idT=1406;2027",
        "guidePdf": "https://www.uv.es/recursos/fatwirepub/guias/36425-ANG-2026-27.pdf",
        "subgroups": ["A-T", "A-P", "A-L1"],
        "subgroupLabels": {
            "A-T": "Teoria (Aula)",
            "A-P": "Pratica in Aula",
            "A-L1": "Laboratorio (INGLESE)",
        },
        "examSubgroup": "A-T",
        "unipaMatch": "21916 + 21917 (3+3 CFU, solo idoneità senza media voto!)",
        "software": ["Python (Pandas, Matplotlib, Seaborn, Plotly, Dash)", "R (ggplot2, Shiny)", "QGIS (mappe e dati spaziali)"],
        "syllabus": [
            "Introduzione alla visualizzazione: percezione del colore, simbologia, estetica e open data",
            "Tipi di grafici multivariati, dati testuali, serie storiche e dati spaziali",
            "Grafici avanzati in Python (Matplotlib, Seaborn) e in R (ggplot2)",
            "Dati geospaziali: proiezioni cartografiche, QGIS, buffer/overlay/interpolazione, mappe tematiche in Python e R",
            "Visualizzazione interattiva e dashboard: Plotly, Dash (Python) e Shiny (R)",
            "Visualizzazione di grafi e reti (teoria dei grafi, cammino minimo / Dijkstra) in Python e R",
            "7 Laboratori pratici guidati (Pandas, Matplotlib/Seaborn, ggplot2, GIS/QGIS, Spaziale Python/R, Dash, Shiny)",
        ],
        "evaluation": {
            "summary": "60% Prove oggettive SE1 (min. 4/10) + 25% Mini-progetti/prelab SE2 + 15% Continua SE3",
            "items": [
                {"weight": "50%", "label": "Test individuali di teoria (SE1-1)", "detail": "Minimo 4/10 richiesto per fare media."},
                {"weight": "10%", "label": "Test & consegne di laboratorio (SE1-2)", "detail": "Minimo 4/10 richiesto."},
                {"weight": "20%", "label": "Mini-progetti (SE2-1)", "detail": "1–2 mini-progetti su dati geospaziali e dashboard con dati reali. NON recuperabile (0 se non consegnato)."},
                {"weight": "5%", "label": "Test pre-laboratorio (SE2-2)", "detail": "Brevi quiz prima del lab. NON recuperabile."},
                {"weight": "15%", "label": "Valutazione continua (SE3)", "detail": "1% frequenza + 14% esercizi/problemi proposti. NON recuperabile."},
            ],
            "warnings": [
                "Per passare basta arrivare al 5/10 complessivo (con almeno 4/10 in SE1-1 e SE1-2): a Palermo ti convalida 2 idoneità senza incidere sulla media!",
                "Attenzione: SE2 (25%, inclusi i mini-progetti!) e SE3 (15%) NON sono recuperabili in 2ª convocatòria — conviene consegnare sempre i mini-progetti per blindare il 5!",
                "Il laboratorio A-L1 del venerdì pomeriggio (17:30–20:30) è interamente in INGLESE con la coordinatrice Prof.ssa Cristina Portalés Ricart!",
            ],
        },
        "tips": [
            "Il tuo lab A-L1 è in INGLESE (7 venerdì pomeriggio 17:30–20:30, AULA AE 2.1.2) — super tranquillo come orario dopo la mattina!",
            "ATTENZIONE GIOVEDÌ: la teoria (A-T / A-P) inizia alle 15:00 a Burjassot, solo 30 minuti dopo la fine di Sampling and Surveys (14:30 a Tarongers). Avvisa fin dalla prima lezione la Prof.ssa Portalés / Prof. Mateo che arrivi con il Tram L4 da Tarongers e potresti entrare con 10–15 min di ritardo!",
            "Già conosci benissimo R e ggplot2: sfrutta i laboratori e i mini-progetti per assicurarti il passaggio senza stress sull'esame finale.",
        ],
    },
    {
        "code": "36510",
        "nameEn": "Digital Business Creation",
        "nameIt": "Creazione di Imprese Digitali",
        "nameEs": "Creación de Empresas Digitales",
        "ects": 6,
        "attending": False,
        "priority": "NON FREQUENTATA — Solo per LA",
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
            "BI-I": "Pratica Informatica",
            "BI-T": "Teoria (Aula)",
        },
        "examSubgroup": "BI-T",
        "unipaMatch": "Nessun obbligo di sostenimento — inserita per rispettare la quota 50% Facultat d'Economia nel Learning Agreement",
        "software": ["Business Model Canvas", "Piattaforma Innogene", "Strumenti AI / Pitching"],
        "syllabus": [
            "Imprenditorialità, startup e digitalizzazione aziendale",
            "Design Thinking, Business Model Canvas, Lean Startup e piattaforma Innogene",
            "Business plan per progetti digitali: mercato, operations, piano economico-finanziario e pitching",
            "Finanziamento startup, incubatori, acceleratori ed ecosistema imprenditoriale",
        ],
        "evaluation": {
            "summary": "NON FREQUENTATA (solo per LA) — Progetto di gruppo + incarichi individuali + visite obbligatorie",
            "items": [
                {"weight": "100%", "label": "Valutazione continua + Business Plan di gruppo (3–4 studenti)", "detail": "Presentazioni intermedie, prototipo, presentazione finale e visite/seminari con frequenza obbligatoria."},
            ],
            "warnings": [
                "Hai scelto di NON frequentare e NON sostenere questa materia: è nascosta di default dal calendario e dall'export .ics.",
                "Puoi riattivarla temporaneamente con lo switch in alto solo se ti serve consultare orari/esami o verificare il Learning Agreement.",
                "Nota burocratica: ricordati solo che sul Transcript of Records finale apparirà come 'No presentado' / non sostenuta (normale se non ti serve per il riconoscimento a Palermo, verifica solo i requisiti minimi di CFU della borsa Erasmus UniPa — di solito bastano 12–18 CFU superati con le altre 3 materie!).",
            ],
        },
        "tips": [
            "Tenuta in matricola unicamente per soddisfare il vincolo del 50% di crediti presso la Facultat d'Economia (12 ECTS su 24 totali).",
            "Non preoccuparti delle sue lezioni del lunedì mattina (10:30–14:30): con lo switch spento non sporcano il tuo planner!",
        ],
    },
]


def fetch_html(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; ErasmusValenciaPlanner/1.0)",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        return raw.decode(charset, errors="replace")


def strip_tags(text: str) -> str:
    cleaned = re.sub(r"<[^>]+>", " ", text)
    cleaned = html_lib.unescape(cleaned)
    cleaned = cleaned.replace("\xa0", " ")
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


WEEKDAY_IT = {
    0: "Lunedì",
    1: "Martedì",
    2: "Mercoledì",
    3: "Giovedì",
    4: "Venerdì",
    5: "Sabato",
    6: "Domenica",
}


def day_to_it(day_str: str) -> str:
    wd = WEEKDAY_MAP.get(day_str.strip().lower())
    return WEEKDAY_IT[wd] if wd is not None else day_str


def parse_dmy(s: str) -> dt.date:
    d, m, y = map(int, s.strip().split("/"))
    return dt.date(y, m, d)


def parse_professors(page_html: str, target_subgroups: set[str]) -> dict[str, list[str]]:
    """
    UV's <table class="tabla-subgrupos"> omits closing </tr> tags!
    Parse by splitting on <tr ...> and reading the first 4 <td> cells of each row.
    """
    profs: dict[str, list[str]] = {sg: [] for sg in target_subgroups}
    m = re.search(
        r'<table[^>]*class="[^"]*tabla-subgrupos[^"]*"[^>]*>(.*?)</table>',
        page_html,
        re.S | re.I,
    )
    if not m:
        return profs
    table_html = m.group(1)
    chunks = re.split(r"<tr[^>]*>", table_html, flags=re.I)
    for chunk in chunks:
        tds = re.findall(r"<td[^>]*>(.*?)</td>", chunk, re.S | re.I)
        if len(tds) >= 2:
            prof_name = strip_tags(tds[0]).title()
            subgroup = strip_tags(tds[1]).upper()
            if subgroup in target_subgroups and prof_name:
                if prof_name not in profs[subgroup]:
                    profs[subgroup].append(prof_name)
    return profs


def parse_exams(page_html: str, course_cfg: dict[str, Any]) -> list[dict[str, Any]]:
    exams: list[dict[str, Any]] = []
    tables = re.findall(
        r'<table[^>]*class="[^"]*tabla-examenes[^"]*"[^>]*>(.*?)</table>',
        page_html,
        re.S | re.I,
    )
    for tbl in tables:
        if "Examinations" not in tbl and "convocat" not in tbl.lower():
            continue
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", tbl, re.S | re.I)
        for row in rows:
            tds = [strip_tags(x) for x in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S | re.I)]
            if len(tds) < 3:
                continue
            call_raw, subgroup_raw, dt_raw = tds[0], tds[1], tds[2]
            sg_match = re.search(r"Subgroup\s+([A-Z0-9\-]+)", subgroup_raw, re.I)
            sg = sg_match.group(1).upper() if sg_match else subgroup_raw.upper()
            if course_cfg["examSubgroup"] and sg != course_cfg["examSubgroup"]:
                continue
            dtm = re.search(r"(\d{2}/\d{2}/\d{4})\s+(\d{2}:\d{2})", dt_raw)
            if not dtm:
                continue
            d_obj = parse_dmy(dtm.group(1))
            time_str = dtm.group(2)
            is_first = "primera" in call_raw.lower() or "1" in call_raw
            call_num = 1 if is_first else 2
            exams.append(
                {
                    "id": f"exam-{course_cfg['code']}-c{call_num}",
                    "courseCode": course_cfg["code"],
                    "call": call_num,
                    "callLabel": "1ª Convocatòria" if call_num == 1 else "2ª Convocatòria",
                    "callRaw": call_raw,
                    "subgroup": sg,
                    "date": d_obj.isoformat(),
                    "start": time_str,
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
    tables = re.findall(
        r'<table[^>]*class="[^"]*tabla-examenes[^"]*"[^>]*>(.*?)</table>',
        page_html,
        re.S | re.I,
    )
    for tbl in tables:
        if "Class time" not in tbl:
            continue
        m_start = re.search(r"Start date\s*</td>\s*<td[^>]*>\s*(\d{2}/\d{2}/\d{4})", tbl, re.I)
        m_end = re.search(r"End date\s*</td>\s*<td[^>]*>\s*(\d{2}/\d{2}/\d{4})", tbl, re.I)
        if m_start:
            res["startDate"] = parse_dmy(m_start.group(1)).isoformat()
        if m_end:
            res["endDate"] = parse_dmy(m_end.group(1)).isoformat()
    return res


def parse_sessions(
    page_html: str,
    course_cfg: dict[str, Any],
    profs_by_sg: dict[str, list[str]],
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """
    Parse every <li class="subgrup-<SG>"> matching enrolled subgroups.
    Expands date ranges (BIA courses) weekly while skipping UV official holidays,
    and preserves exact single-day entries (ETSE courses).
    """
    sessions: list[dict[str, Any]] = []
    sg_summary: dict[str, dict[str, Any]] = {}
    enrolled = set(course_cfg["subgroups"])

    li_pattern = re.compile(
        r'<li[^>]*class="[^"]*subgrup-([A-Za-z0-9\-]+)[^"]*"[^>]*>(.*?)</li>',
        re.S | re.I,
    )
    seen_keys: set[tuple[str, str, str, str, str]] = set()

    for m in li_pattern.finditer(page_html):
        sg = m.group(1).upper()
        if sg not in enrolled:
            continue
        body = m.group(2)
        info_m = re.search(r'<div[^>]*class="[^"]*info-asignatura-app[^"]*"[^>]*>(.*?)</div>', body, re.S | re.I)
        if not info_m:
            continue
        spans = [strip_tags(s) for s in re.findall(r"<span[^>]*>(.*?)</span>", info_m.group(1), re.S | re.I)]

        # First non-empty span is usually the language ("Castellà", "Anglés", etc.)
        lang_raw = ""
        for sp in spans:
            if sp and not sp.startswith(("Franja:", "Days:", "Start:", "Finish:", "Place:")):
                lang_raw = sp
                break
        lang_code, lang_it = normalize_lang(lang_raw)

        # Group fields into individual schedule blocks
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

            dates_to_add: list[dt.date] = []
            if d_start == d_end:
                dates_to_add.append(d_start)
            else:
                target_wd = WEEKDAY_MAP.get(day_str.lower())
                cur_d = d_start
                while cur_d <= d_end:
                    if target_wd is None or cur_d.weekday() == target_wd:
                        if cur_d.isoformat() not in NO_CLASS_DATES:
                            dates_to_add.append(cur_d)
                    cur_d += dt.timedelta(days=1)

            for d_obj in dates_to_add:
                iso = d_obj.isoformat()
                dedup_key = (course_cfg["code"], sg, iso, start_t, end_t)
                if dedup_key in seen_keys:
                    continue
                seen_keys.add(dedup_key)
                count_sg += 1
                sessions.append(
                    {
                        "id": f"cls-{course_cfg['code']}-{sg}-{iso}-{start_t.replace(':','')}",
                        "type": "class",
                        "courseCode": course_cfg["code"],
                        "subgroup": sg,
                        "subgroupLabel": course_cfg["subgroupLabels"].get(sg, sg),
                        "date": iso,
                        "weekday": d_obj.weekday(),  # 0=Mon..6=Sun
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
            "langCode": lang_code,
            "lang": lang_it,
            "rooms": sorted(rooms_set),
            "slots": sorted(slots_set),
            "professors": profs_by_sg.get(sg, []),
            "sessionCount": count_sg,
        }

    sessions.sort(key=lambda s: (s["date"], s["start"], s["courseCode"]))
    return sessions, sg_summary


def detect_tight_transfers(sessions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Detect days where the student (among ATTENDING courses) has classes on BOTH
    Tarongers and Burjassot and compute exact transfer minutes between them.
    """
    by_day: dict[str, list[dict[str, Any]]] = {}
    for s in sessions:
        if not s["attending"]:
            continue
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
                severity = "tight" if gap < 45 else "ok"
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
                        "severity": severity,
                    }
                )
    return transfers


def build_payload() -> dict[str, Any]:
    all_sessions: list[dict[str, Any]] = []
    all_exams: list[dict[str, Any]] = []
    courses_out: list[dict[str, Any]] = []

    for cfg in COURSES_CONFIG:
        print(f"Fetching UV live page for {cfg['code']} ({cfg['nameEn']})...", flush=True)
        page_html = fetch_html(cfg["uvUrl"])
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
                "subgroupDetails": [sg_summary[sg] for sg in cfg["subgroups"] if sg in sg_summary],
                "sessionCount": len(sessions),
                "exams": exams,
            }
        )

    all_sessions.sort(key=lambda s: (s["date"], s["start"], s["courseCode"]))
    all_exams.sort(key=lambda e: (e["date"], e["start"], e["courseCode"]))
    transfers = detect_tight_transfers(all_sessions)

    now_utc = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    payload = {
        "meta": {
            "student": "Fabio Andreassi",
            "unipaId": "0799449",
            "uvExp": "3146",
            "uvNif": "M95319798",
            "uvPlan": "1832 — Movilidad entrante Facultat d'Economia",
            "academicYear": "2026-27",
            "semester": "2° Quadrimestre (Spring 2027)",
            "termStart": "2027-02-01",
            "classesEnd": "2027-05-21",
            "erasmusEnd": "2027-07-02",
            "generatedAt": now_utc,
            "source": "Universitat de València — Live Official Endpoints",
        },
        "courses": courses_out,
        "sessions": all_sessions,
        "exams": all_exams,
        "holidays": HOLIDAYS,
        "milestones": MILESTONES,
        "transfers": transfers,
    }
    return payload


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    payload = build_payload()

    # Compact summary check
    active_sessions = [s for s in payload["sessions"] if s["attending"]]
    tight = [t for t in payload["transfers"] if t["severity"] == "tight"]
    print(
        f"OK: {len(payload['courses'])} courses | "
        f"{len(active_sessions)} active sessions ({len(payload['sessions'])} total incl. 36510) | "
        f"{len(payload['exams'])} exams | {len(tight)} tight-transfer days"
    )

    if len(active_sessions) < 40 or len(payload["exams"]) < 6:
        print("ERROR: Unexpectedly low parsed counts — aborting overwrite.", file=sys.stderr)
        return 1

    json_text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    JSON_OUT.write_text(json_text, encoding="utf-8")
    JS_OUT.write_text(
        "// Auto-generated offline fallback snapshot from scripts/fetch_uv_data.py\n"
        f"window.UV_FALLBACK_DATA = {json_text.strip()};\n",
        encoding="utf-8",
    )
    print(f"Wrote {JSON_OUT} and {JS_OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
