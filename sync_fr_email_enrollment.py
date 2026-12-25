# Databricks notebook source
# MAGIC %pip install gspread google-auth requests

# COMMAND ----------

import re

import gspread
import requests
from google.oauth2.service_account import Credentials

SHEET_ID = "REDACTED_ID"
CRED = "/Workspace/Shared/weekly_business_dashboard/gsheet_cred.json"
ENDPOINT = "https://example.invalid"


creds = Credentials.from_service_account_file(
    CRED, scopes=["https://example.invalid"]
).with_subject("user@example.com")
sheet = gspread.authorize(creds).open_by_key(SHEET_ID)
fr_tab = sheet.worksheet("FR Level Review - HH")
hr_tab = sheet.worksheet("HR Data (Don't edit)")
assert fr_tab.id == 0 and hr_tab.id == 39330037, "Wrong Hawkish tabs"

fr_values = fr_tab.get(f"A4:T{fr_tab.row_count}")
hr_values = hr_tab.get(f"A1:T{hr_tab.row_count}")
assert [value.strip() for value in fr_values[0][:3]] == ["Status", "E Code", "FR name"]
assert re.sub(r"\s+", " ", fr_values[0][19]).strip().upper() == "OG: SA_ID"
assert [value.strip() for value in hr_values[0][2:5]] == ["person STATUS", "EMPLOYEE CODE", "EMPLOYEE NAME"]

email_by_code = {}
conflicting_codes = set()
for raw in hr_values[1:]:
    row = (raw + [""] * 20)[:20]
    code, email = row[3].strip().upper(), row[17].strip().lower().lstrip(" •")
    if not code or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        continue
    if code in email_by_code and email_by_code[code] != email:
        conflicting_codes.add(code)
    email_by_code[code] = email

pending_codes = {
    row[3].strip().upper() for raw in hr_values[1:]
    for row in [(raw + [""] * 20)[:20]]
    if row[2].strip().upper() == "CONFIRM DOJ PENDING"
    and row[7].strip().upper() in ("FIELD RECRUITER", "SENIOR FIELD RECRUITER")
    and row[3].strip()
}
fr_codes = {raw[1].strip().upper() for raw in fr_values[1:] if len(raw) > 1}
pending_only_codes = pending_codes - fr_codes
pending_only = []
for raw in hr_values[1:]:
    row = (raw + [""] * 20)[:20]
    if row[3].strip().upper() not in pending_only_codes:
        continue
    pending_only.append(["CONFIRM DOJ PENDING", row[3], row[4]] + [""] * 17)

frs = []
missing_email = 0
missing_oa = 0
for raw in fr_values[1:] + pending_only:
    row = (raw + [""] * 20)[:20]
    code, status = row[1].strip().upper(), row[0].strip().upper()
    if not code or (status not in ("ACTIVE", "PIP") and code not in pending_codes):
        continue
    email = email_by_code.get(code)
    if not email or code in conflicting_codes:
        missing_email += 1
        continue
    oa_id = row[19].strip()
    if not re.fullmatch(r"[0-9]+", oa_id):
        missing_oa += 1
        # ponytail: stable pilot identity until a real OA migration is needed.
        oa_id = ("82" if code.startswith("FY") else "81") + re.sub(r"\D", "", code).zfill(10)
    frs.append({"email": email, "ops_agent_id": oa_id})

assert 100 <= len(frs) <= 500, f"Hawkish roster unexpectedly sized: {len(frs)} mapped FRs"
assert len({row["email"] for row in frs}) == len(frs), "Duplicate FR email"
assert len({row["ops_agent_id"] for row in frs}) == len(frs), "Duplicate OA login"

response = requests.post(
    ENDPOINT,
    json={"rows": frs},
    headers={"x-sync-key": dbutils.secrets.get(scope="fr_ping_recorder", key="ingest_key")},
    timeout=60,
)
response.raise_for_status()
print(f"FR Ping Recorder roster sync: {response.json()} (missing email: {missing_email}, pilot IDs: {missing_oa})")
