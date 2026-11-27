# מונחים לאפיון ולפרומפט בנייה

| הדרישה בעברית | המונח באנגלית | משפט מוכן לפרומפט |
|---|---|---|
| מי רשאי לבצע פעולה | Server-side authorization | Check the user's role on the server before approving an order. |
| הפרדת לקוחות | Tenant isolation | Limit each query to records owned by the signed-in user's organization. |
| צפייה בלבד | Read-only access | Allow the viewer to read records. Reject write requests for that role. |
| אישור אנושי לפני פעולה | Explicit user approval | Show a preview. Send only after an authorized user confirms. |
| תיעוד פעולות | Audit trail | Record who approved the change, when it occurred, and which record changed. |
| שמירת מפתחות | Server-side secret management | Load credentials on the server. Exclude secret values from responses and logs. |
| כניסה, יציאה ותוקף החיבור | Session lifecycle | After sign-out, require a new login before displaying private records. |
| הגבלת קצב בקשות | Rate limiting | Enforce the agreed request limit and display a retry time when reached. |
| משך שמירת המידע | Data retention | Remove expired records according to the retention period chosen by the owner. |
| התאוששות מכשל | Recovery and idempotency | Retry an interrupted approval without creating a duplicate record. |
| בדיקת קלט | Input validation | Validate field types and lengths on the server. Show field-specific errors. |
| סקירת אבטחה של המוצר | Threat modeling | Map the assets, trust boundaries, and protective controls for this workflow. |
