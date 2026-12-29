# API Coverage Matrix — Test Suite 2 (Dr.Mayday Backend v1)

> **Source Spec:** `docs/openapi-v3-snapshot.json` (`http://160.191.46.107:8090/v3/api-docs`)  
> **Total Endpoints:** **172 / 172** (39 Controllers)  
> **Total Test Cases:** **2,080 unique TCs** (12 TCs per endpoint + 16 cross-cutting advanced scenarios)  
> **Audit Status:** `0` missing · `0` extra · `0` out-of-range (all endpoints strictly 10–15 TCs) · `0` duplicate TC IDs · `0` legacy codes · `0` mocks

## Module Summary

| Module | Spec File | Controllers Covered | Endpoints | TCs / Endpoint | Total TCs |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `m01_auth` | `tests/m01_auth/auth.spec.ts` | `auth-controller` | 7 | 12 | 84 |
| `m02_profile` | `tests/m02_profile/profile.spec.ts` | `profile-controller` | 8 | 12 | 96 |
| `m03_admin_users_persons` | `tests/m03_admin_users_persons/admin_users_persons.spec.ts` | `admin-controller` (users + persons) | 10 | 12 | 120 |
| `m03_admin_users_persons` | `tests/m03_admin_users_persons/admin_staff_patients.spec.ts` | `admin-controller` (staff + patients) | 8 | 12 | 96 |
| `m04_rbac_roles_permissions` | `tests/m04_rbac_roles_permissions/rbac_roles_permissions.spec.ts` | `role`, `role-permission`, `permission` | 11 | 12 | 132 |
| `m05_org_branches_clinics` | `tests/m05_org_branches_clinics/org_branches_clinics.spec.ts` | `branch`, `clinic`, `doctor-patient` | 12 | 12 | 144 |
| `m06_triage_red_alert` | `tests/m06_triage_red_alert/triage_and_request_logs.spec.ts` | `red-flag-screening`, `request-log` | 9 | 12 | 108 |
| `m07_templates_dynamic_forms` | `tests/m07_templates_dynamic_forms/templates_and_form_records.spec.ts` | `form-template`, `form-record`, `answer-image` | 17 | 12 | 204 |
| `m08_medical_records_core` | `tests/m08_medical_records_core/medical_records_core.spec.ts` | `medical-record`, `patient-medical-record`, `medical-record-context` | 11 | 12 | 132 |
| `m09_exams_vitals_findings` | `tests/m09_exams_vitals_findings/exams_vitals_findings.spec.ts` | `exam`, `pre-visit-report`, `vital-signs`, `exam-findings`, `acute-diagnosis`, `chronic-diagnosis` | 12 | 12 | 144 |
| `m10_lesion_tracking_details` | `tests/m10_lesion_tracking_details/lesion_tracking_and_details.spec.ts` | `lesion-episode`, `lesion-location`, `lesion-photo`, `lesion-details` | 19 | 12 | 228 |
| `m11_uas7_aas7_diaries` | `tests/m11_uas7_aas7_diaries/uas7_aas7_diaries.spec.ts` | `uas-7`, `aas-7` | 11 | 12 | 132 |
| `m12_clinical_assessments_labs` | `tests/m12_clinical_assessments_labs/clinical_assessments_labs.spec.ts` | `activity-assessment`, `proms`, `lab-result`, `stimulation-test` | 11 | 12 | 132 |
| `m13_prescriptions_notifications_media` | `tests/m13_prescriptions_notifications_media/prescriptions_notifications_media.spec.ts` | `prescription`, `notification`, `attachment` | 12 | 12 | 144 |
| `m14_master_catalogs` | `tests/m14_master_catalogs/master_catalogs.spec.ts` | `medicine`, `test-type`, `wheal-characteristic` | 14 | 12 | 168 |
| `advanced_scenarios` | `tests/advanced_scenarios/concurrency_security_and_clinical_rules.spec.ts` | Cross-cutting Concurrency, Token Lifecycle, Clinical Rules & Red-Alert Flow | — | — | 16 |
| **Total** | **16 spec files** | **39 / 39 Controllers** | **172 / 172** | **12 (strictly 10–15)** | **2,080** |

## Standard 12-Case Structure Per Endpoint

Each endpoint `describe` block covers all 4 mandatory QA dimensions:
1. **Happy Path (`1000`):** Full valid payload, minimal valid payload, filters/pagination/query variations.
2. **Validation & Negative Cases (`1001`, `1004`, `1005`):** Missing required fields, wrong data types, malformed JSON, boundary/enum/regex violations, non-existent IDs, duplicate/conflict checks.
3. **Security / Auth / RBAC / IDOR (`1002`, `1003`, `1007`):** Missing Authorization header, malformed/forged JWT, unauthorized role access, cross-patient IDOR attempts.
4. **Edge Cases:** Boundary values, Vietnamese Unicode & clinical symbols (`≥`, `≤`, `°C`, `mmHg`, `SpO₂`), SQLi/XSS payload safety (`HTTP < 500`), high pagination offsets (`page=99999`), file uploads (valid PNG, invalid text, spoofed `.png`, 11MB oversized buffer).
