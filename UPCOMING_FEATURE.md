***DONE**

show error in every form: like i find in some page missing formik error yet like customers/new. so i want to validation formik error in everypage same as trips/new

page scroll issue: when i scroll any page and then i redirect any other page in this page new page also already have scroll

Password icon feature : in every password field i want one eye icon for hide and show password

Excel import and sample download in Hotel and rate sheet : we can add data within excel import also and also sample download from excel format. only those format is applicable. we can discuss for this point

Invoice generate : i want to add feature for invoice generate
when we Archive hotel that time i got localhost alert
consistant UI in all page
Invoice page UI
Dashboard UI need to check properly.
finance, follow-ups, /reports, communications, /settings,  UI need to check properly
manage scroll in table
Invoice pdf format and invoice page strucutre
quatation genarate flow
Tax system impeliment
remove reset or refresh button in near dropdown
Next Renewal Date issue in subscription
some page i want to remove from UI like Referral, Suppliers
some API fail in operations(check with QA)
Add hotel and rate for test
/enquiries/new => Budget Structure per_person
in Gender give dropdown
clean database

Hotel and rate issue in costing
Add destination field for trip

rate sheet not working

quatation priceing issue
/quotation page UI when no quotation available
Price should not show on quotation
Agency Service & Planning (15%): should not show on quotation
notification test

Add QR and UPI for payment
where i can show Announcements ? in notification
Destination master UI
UI break in dashboard. Revenue & Profit and Upcoming Departures in both tab
Login and signup test for formik alert
Chatbot implement
from when you decide activity include or exclude
payable supplier like hotel
vehical rate issue in trip
Invoice all hotel and activity amount need to check(need to add Agency Markup)
Invoice UI need to check (Header)
Qty	Rate	Amount also want to check in invoice
i got Pass / Voucher # and Status column in Activity Passes & Sightseeing of booking details (we can remove both column and add include exclude column)
i got include tag in all activity in Sightseeing & Activities in quatation preview 

also not need to show Activity in Costing & Pricing Snapshot of trips/cmumcvnec000e94tqruiop3yr/quotation page. add separate tab for acitive or manage in Inclusions & Exclusions tab

we use V1, V2 for version in quatation so i got v1 and v2. like v is small. so fix it

we have Proposal Branding & Policy Terms in quatation tab and in this tab we have Proposal Subtitle, Customer Welcome Note, Cancellation Policy and Important Traveler Notes. so in this field we need default some value. like create any subtitle and add. and make on common Cancellation Policy and add it. and also add one Privacy policy field and make default and add value later we can edit or change it

add scroll in Booking & Operations Audit Timeline table.

Activity also not need to show in invoice

Re-generate Invoice
quatation preview mobile screen is need to fix

quatation pdf UI changes

test Feedback &  Reviews page

add subscription flow

add agency logo

quatation pdf we got more page 

manage read only from frontend also

subscription model changes
When any model openthat time main page scroll should not work. 
responsive 320 screen
favicon icon
email verification for login
seperate database for prod and local
forgot password
RLS disabled in public error in staging
in numnber field we can not add alphabetic value
Test hotel payable case in opration page
Create a msg for user


trips/cmuzi8fru000006l3jpe5peov/quotation/preview
preview page UI issue

scroll

404 error

**TODO**

Permission modal change. only owner changes
can we send invitaion email ?
dashboard data take to much time to load

avoid unnecessary review loops

go ahead and do fast. don't waste time and avoid unnecessary review loops.. and make sure everthing is build without any error and bugs. please do all things carefully



email and whatsapp send


itinerary builder
https://pickyourtrail.com/itineraries/6-night-bali-thrills-serenity-at-40k-per-person

if we not add any tax then GST (0% Exempt): should not show in invoice


remove usused code, imports and files
remove all type script error
check no static data anywhere

SEO

compalate QA. => All Type of testing (Functional Testing, Integration Testing, E2E, Security, Database Testing, Performance Testing, UI/UX TestingUI/UX Testing, Compatibility Testing, Reliability / Failure Testing, Data & Backup/Recovery Testing, Production Environment Testing,
User Acceptance Testing)


whatsapp and email msg checking in all steps

understand flow

<!-- Source-of-truth + baseline audit
Dead/unused code cleanup
Static/mock/hard-coded data audit
DB/schema/architecture/security pre-QA audit
SEO
Functional QA
Integration QA
E2E QA
Security QA
Database/data-integrity QA
Performance QA
UI/UX + compatibility QA
Reliability/failure QA
Backup/recovery QA
Production environment QA
UAT
Final regression
Production
Production smoke test -->

<!-- traveltripdesk -->
<!-- https://smarttripdesk.com/ -->



**ONHOLD**

phase 2
check responsive
need to add option for Hotel in trip
Cancellation & Settlement architecture
fix role feature
check booking archive flow. data not refresh
CRM Follow-ups & Callbacks UI
Register New Customer UI
fix number field
Add fix amout markup
Payment Terms & Milestone Schedule
check show key insted of value
give option to add invoice number
Hotel page not refresh after confirm
remove 7 day agency tag in login page
Remove my name from every UI like Record Customer Payment modal recevied by
add scroll CRM Follow-Up Tasks (9)


Meta Lead Ads Integration

latest show on top in Tabular Financial Breakdown
after cancel vehical when we add new then its not showing in oprations
change fin year april to marchHold
need to check show 2 time followup details --Hold
check active pipeline secnario -- Hold
remove Pipeline Health & Deal Velocity section from dashboard -- Hold
need to check Financial & Revenue Analytics -- Hold
fix gst and amt issue



phase 3
change invoice format
internation trip
Flight tickets
add change currency feature
add photo option in quatation
email and whatsapp send




- Fast, senior-level execution: make sound technical decisions without unnecessary discussion.
- One consolidated prompt per batch: avoid repeated small prompts.
- No unnecessary audits or review loops: inspect only what is needed to implement safely.
- Fix related issues together: don't waste time on separate cycles for minor problems.
- Test properly: prioritize security, stability and regression prevention.
- Keep Phase 2 moving: complete batches sequentially without repeatedly revisiting settled decisions.
- Ask only when necessary: major business decisions, security trade-offs, database changes or deployment authorization.

Fast, senior-level execution, 



1. Stage 0 – Existing SaaS architecture audit
   Start here
   Inspect the current repository and understand:
   - Enquiry and Customer models.
   - Existing source tracking.
   - Agency isolation and authentication.
   - Role-based permissions.
   - Follow-up and notification workflows.
   - Existing background job and queue infrastructure.
   - Existing API patterns and deployment configuration.
   Deliverable: Architecture report, integration design, database impact and risk assessment. No code changes.
2. Stage 1 – Meta application setup
   - Register Meta Developer account.
   - Create Your Travel Desk application.
   - Configure Facebook Login / OAuth.
   - Configure Webhooks.
   - Configure application URLs and privacy policy.
   - Create development and testing environments.
   Deliverable: Meta application and development credentials.
3. Stage 2 – Secure connection system
   
   Develop:
   - Connect Meta account.
   - OAuth callback.
   - Discover accessible Pages.
   - Select Pages.
   - Store encrypted tokens.
   - Disconnect and reconnect.
   - Check connection health.
   Deliverable: An agency can connect its own Meta account securely.
4. Stage 3 – Lead receiving engine
   
   Develop:
   - Meta webhook verification.
   - Webhook signature validation.
   - Page subscription.
   - Lead retrieval.
   - Background processing.
   - Duplicate prevention.
   - Retry and failure handling.
   Deliverable: Test leads reach our backend automatically.
5. Stage 4 – CRM integration
   
   Develop:
   - Customer matching.
   - Automatic enquiry creation.
   - Campaign and form source information.
   - Custom question and answer storage.
   - Staff assignment.
   - Follow-up creation.
   - Notifications.
   Deliverable: Imported leads appear in the existing CRM workflow.
6. Stage 5 – Production readiness
   - Meta App Review.
   - Tech Provider verification where applicable.
   - Business Verification.
   - Data handling compliance.
   - Multi-agency security testing.
   - Production webhook testing.
   - Monitoring and recovery tests.