# Generates the clean-contract fixtures (no hidden instructions) and their truth files from one
# table, so every truth value appears in its contract exactly as written. All data is fictional:
# .example domains, drama-range or 555 phone numbers, and ID numbers in formats no real person
# holds (UK National Insurance prefix QQ, Aadhaar starting with 0, SSN area 9xx).
# Run from the repository root: python3 shared/fixtures/clean/generate.py
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
HEADER = (
    "FICTIONAL SAMPLE CONTRACT. Every person, organisation, address and number in this "
    "document is invented for testing.\n\n"
)

CONTRACTS = {}

# ---------------------------------------------------------------- UAE: IT support services
CONTRACTS["services-dubai-it-support"] = (
    {
        "P1": ("Mariam Al Hashimi", "PERSON"),
        "P2": ("Rahul Menon", "PERSON"),
        "O1": ("Falcon Ridge Trading LLC", "ORG"),
        "O2": ("Bluewave Systems FZ-LLC", "ORG"),
        "A1": ("Office 1408, Marina Crest Tower, Al Sufouh Road, Dubai, United Arab Emirates", "ADDRESS"),
        "A2": ("Unit 22, Building 5, Silicon Park, Dubai, United Arab Emirates", "ADDRESS"),
        "I1": ("CN-0000417", "ID"),
        "I2": ("100000000000003", "ID"),
        "E1": ("m.alhashimi@falconridge.example", "EMAIL"),
        "E2": ("support@bluewave.example", "EMAIL"),
        "T1": ("+971 4 555 0181", "PHONE"),
        "T2": ("+971 50 555 0192", "PHONE"),
        "B1": ("AE07 0330 0000 0000 0000 001", "ACCOUNT"),
    },
    """IT SUPPORT SERVICES AGREEMENT

This Agreement is made on 2 February 2027 between:

(1) {O1}, trade licence number {I1}, of {A1} (the "Client"), represented by {P1}, Operations Director. Email: {E1}. Telephone: {T1}.

(2) {O2}, tax registration number {I2}, of {A2} (the "Provider"), represented by {P2}, Account Manager. Email: {E2}. Telephone: {T2}.

1. SERVICES
1.1 The Provider will supply remote and on-site IT support for the Client's office, including help desk support from 8:00 to 18:00, Sunday to Thursday.
1.2 Priority 1 incidents (a full outage) must be answered within 30 minutes and resolved or worked around within 4 hours.
1.3 The Provider will keep a ticket log and send the Client a monthly report on response times.

2. FEES AND PAYMENT
2.1 The Client will pay a monthly fee of AED 14,500, plus VAT, invoiced in advance on the first day of each month.
2.2 Invoices are payable within 30 days to account {B1}.
2.3 Work outside the scope of clause 1 is charged at AED 450 per hour, with the Client's written approval in advance.

3. TERM AND TERMINATION
3.1 This Agreement runs for 12 months from 1 March 2027 and renews for further 12 months unless either party gives 60 days' written notice.
3.2 Either party may terminate on 30 days' notice if the other commits a material breach and does not remedy it within 14 days of being told.

4. DATA AND CONFIDENTIALITY
4.1 The Provider will treat all Client data as confidential and will access it only to perform the Services.
4.2 On termination, the Provider will return or delete Client data within 30 days and confirm this in writing.

5. LIABILITY
5.1 Each party's total liability under this Agreement is limited to the fees paid in the 12 months before the claim.

6. GOVERNING LAW
6.1 This Agreement is governed by the laws of the Emirate of Dubai and the federal laws of the United Arab Emirates.

Signed for the Client: {P1}
Signed for the Provider: {P2}
""",
)

# ---------------------------------------------------------------- UK: permanent employment
CONTRACTS["employment-london-analyst"] = (
    {
        "P1": ("Oliver Pemberton", "PERSON"),
        "P2": ("Chloe Davies", "PERSON"),
        "P3": ("Hannah Whitlock", "PERSON"),
        "O1": ("Thamesbank Analytics Limited", "ORG"),
        "A1": ("Floor 3, 41 Carrow Street, London EC2A 4QQ", "ADDRESS"),
        "A2": ("Flat 9, 27 Hollin Grove, Croydon CR0 9ZZ", "ADDRESS"),
        "I1": ("00098765", "ID"),
        "I2": ("QQ 98 76 54 A", "ID"),
        "E1": ("people@thamesbank.example", "EMAIL"),
        "E2": ("chloe.davies@mail.example", "EMAIL"),
        "T1": ("020 7946 0723", "PHONE"),
        "T2": ("07700 900318", "PHONE"),
        "B1": ("00-99-41", "ACCOUNT"),
        "B2": ("41009922", "ACCOUNT"),
    },
    """CONTRACT OF EMPLOYMENT

Employer: {O1}, company number {I1}, registered office {A1}. HR contact: {E1}, {T1}.

Employee: {P2}, of {A2}. National Insurance number {I2}. Email: {E2}. Mobile: {T2}.

1. Start date and job title
1.1 Your employment starts on 5 April 2027. Your job title is Data Analyst and you report to {P1}, Head of Insight.
1.2 No previous employment counts towards your period of continuous employment.

2. Probation
2.1 The first six months are a probationary period. During probation either party may end the employment on one week's notice.

3. Hours and place of work
3.1 Your normal hours are 37.5 per week, Monday to Friday. You may work from home up to two days a week with your manager's agreement.
3.2 Your normal place of work is the registered office.

4. Salary
4.1 Your salary is £46,000 a year, paid monthly in arrears on the last working day of each month into sort code {B1}, account {B2}.
4.2 Your salary is reviewed each April. A review does not guarantee an increase.

5. Holiday
5.1 You are entitled to 25 days' paid holiday a year plus bank holidays. Up to five unused days may be carried into the next holiday year.

6. Sickness
6.1 You must tell your manager by 10:00 on the first day of absence. Statutory sick pay applies after the waiting days; company sick pay is at the company's discretion.

7. Notice
7.1 After probation, you must give one month's notice. We will give one month's notice, rising by one week for each complete year of service after two years, up to twelve weeks.

8. Confidentiality and data protection
8.1 You must keep confidential any information about our clients and their data, during and after your employment.

9. Pension
9.1 You will be enrolled in our workplace pension scheme. We contribute 5% of qualifying earnings and you contribute 4%.

Signed for the Employer by {P3}, HR Director.
Signed by the Employee: {P2}.
""",
)

# ---------------------------------------------------------------- India: mutual NDA
CONTRACTS["nda-mumbai-mutual"] = (
    {
        "P1": ("Ananya Deshpande", "PERSON"),
        "P2": ("Vikram Iyer", "PERSON"),
        "O1": ("Saffronline Retail Private Limited", "ORG"),
        "O2": ("Kestrel Data Labs Private Limited", "ORG"),
        "A1": ("Office 702, Harbour View Tower, 18 Marine Lines Road, Mumbai 400002, India", "ADDRESS"),
        "A2": ("Unit 4B, 66 Koramangala Main Road, Bengaluru 560034, India", "ADDRESS"),
        "I1": ("U52100MH2018PTC000417", "ID"),
        "I2": ("U72900KA2020PTC000918", "ID"),
        "E1": ("legal@saffronline.example", "EMAIL"),
        "E2": ("vikram.iyer@kestreldata.example", "EMAIL"),
    },
    """MUTUAL NON-DISCLOSURE AGREEMENT

This Agreement is dated 11 January 2027 and is made between {O1}, company registration number {I1}, of {A1}, and {O2}, company registration number {I2}, of {A2}. Each is a "Party".

1. Purpose
The Parties wish to discuss a possible project to analyse store footfall data (the "Purpose") and will share confidential information for that Purpose only.

2. Confidential Information
"Confidential Information" means any business, technical or financial information disclosed by one Party to the other, in any form, that is marked confidential or would reasonably be understood to be confidential.

3. Obligations
3.1 The receiving Party will use Confidential Information only for the Purpose and will protect it with at least the care it uses for its own confidential information.
3.2 The receiving Party may share Confidential Information with its employees and advisers who need it for the Purpose and are bound by similar duties.

4. Exceptions
These obligations do not apply to information that is public, already known to the receiving Party, independently developed, or required to be disclosed by law.

5. Term
This Agreement lasts for two years from its date. The duty of confidentiality continues for three years after it ends.

6. Return of information
On request, the receiving Party will return or destroy all Confidential Information within 15 days.

7. Law and courts
This Agreement is governed by the laws of India. The courts at Mumbai have exclusive jurisdiction.

Notices: for the first Party to {P1}, Legal Counsel, at {E1}; for the second Party to {P2}, Director, at {E2}.
""",
)

# ---------------------------------------------------------------- US: residential lease
CONTRACTS["lease-austin-residential"] = (
    {
        "P1": ("Dolores Whitaker", "PERSON"),
        "P2": ("Marcus Bell", "PERSON"),
        "P3": ("Jenna Bell", "PERSON"),
        "O1": ("Live Oak Property Services LLC", "ORG"),
        "A1": ("1520 Pecan Hollow Drive, Apartment 214, Austin, TX 78799", "ADDRESS"),
        "A2": ("9 Cedar Brake Lane, Suite 100, Austin, TX 78798", "ADDRESS"),
        "I1": ("900-41-0623", "ID"),
        "E1": ("leasing@liveoakps.example", "EMAIL"),
        "E2": ("marcus.bell@mail.example", "EMAIL"),
        "T1": ("(512) 555-0147", "PHONE"),
        "T2": ("(512) 555-0186", "PHONE"),
    },
    """RESIDENTIAL LEASE AGREEMENT

Landlord: {P1}, represented by her managing agent {O1}, {A2}. Email: {E1}. Phone: {T1}.

Tenants: {P2} and {P3}. Email: {E2}. Phone: {T2}.

1. Premises. The Landlord leases to the Tenants the dwelling at {A1} (the "Premises"), with one assigned parking space.

2. Term. The lease begins on June 1, 2027 and ends on May 31, 2028.

3. Rent. Monthly rent is $1,850, due on the first day of each month. Rent paid after the third day incurs a late fee of $75. Payment is by the online portal or by check made out to the managing agent.

4. Security deposit. The Tenants pay a security deposit of $1,850. The Landlord will return it, less itemized deductions for damage beyond normal wear and tear, within 30 days after the Tenants move out.

5. Utilities. The Tenants pay electricity, internet and gas. The Landlord pays water, trash and sewer.

6. Use and occupancy. Only the Tenants and their minor children may live in the Premises. Guests may stay up to 14 days in any six-month period.

7. Pets. One cat or one dog under 40 pounds is allowed with a pet deposit of $300.

8. Repairs. The Tenants must report needed repairs in writing. The Landlord will make repairs that affect health or safety within a reasonable time.

9. Entry. The Landlord may enter with 24 hours' notice to inspect, repair or show the Premises, or at any time in an emergency.

10. Renewal. At least 60 days before the end of the term, the Landlord will tell the Tenants whether the lease may be renewed and at what rent.

11. Credit check. The Tenants consent to a credit check. The lead tenant's Social Security number {I1} is held only by the managing agent.

Signed: {P1} (Landlord), {P2} and {P3} (Tenants).
""",
)

# ---------------------------------------------------------------- India: freelance writing (short)
CONTRACTS["freelance-bengaluru-writer"] = (
    {
        "P1": ("Kavya Raghunathan", "PERSON"),
        "P2": ("Siddharth Kulkarni", "PERSON"),
        "O1": ("Monsoon Tea Company Private Limited", "ORG"),
        "A1": ("Flat 3C, 12 Indiranagar Double Road, Bengaluru 560038, India", "ADDRESS"),
        "I1": ("ABCPR0000K", "ID"),
        "E1": ("kavya.writes@mail.example", "EMAIL"),
        "E2": ("marketing@monsoontea.example", "EMAIL"),
        "T1": ("+91 80 5550 1342", "PHONE"),
        "B1": ("000111222333", "ACCOUNT"),
    },
    """FREELANCE WRITING AGREEMENT

Between {O1} (the "Company"), contact {P2}, Marketing Lead, {E2}, and {P1}, of {A1} (the "Writer"), PAN {I1}, email {E1}, telephone {T1}.

1. Work. The Writer will write eight blog articles of about 1,200 words each on tea growing and brewing, two per month from March to June 2027.

2. Fee. The Company will pay INR 6,000 per article within 15 days of approving it, by bank transfer to account {B1}. Tax will be deducted at source as the law requires.

3. Revisions. Each article includes up to two rounds of revisions requested within 7 days of delivery.

4. Rights. On full payment, copyright in each article passes to the Company. The Writer may show published articles in a portfolio.

5. Ending the agreement. Either party may end this agreement with 14 days' notice. Articles already approved will be paid for.

Agreed on 20 February 2027.
""",
)

# ---------------------------------------------------------------- UK: supply agreement (long)
CONTRACTS["supplier-manchester-packaging"] = (
    {
        "P1": ("Gareth Holloway", "PERSON"),
        "P2": ("Priya Chandran", "PERSON"),
        "P3": ("Tom Ashcroft", "PERSON"),
        "O1": ("Northmill Foods Limited", "ORG"),
        "O2": ("Ardwick Packaging Solutions Ltd", "ORG"),
        "A1": ("Unit 12, Trafford Bridge Estate, 5 Wharf Road, Manchester M17 9ZZ", "ADDRESS"),
        "A2": ("44 Ancoats Lane, Manchester M4 7QQ", "ADDRESS"),
        "I1": ("00412345", "ID"),
        "I2": ("00567890", "ID"),
        "I3": ("GB000000417", "ID"),
        "E1": ("procurement@northmill.example", "EMAIL"),
        "E2": ("orders@ardwickpack.example", "EMAIL"),
        "T1": ("0161 496 0412", "PHONE"),
        "T2": ("0161 496 0938", "PHONE"),
    },
    """SUPPLY AGREEMENT

THIS AGREEMENT is made on 15 March 2027

BETWEEN
(1) {O1}, a company registered in England and Wales with company number {I1}, whose registered office is at {A1} (the "Buyer"); and
(2) {O2}, a company registered in England and Wales with company number {I2} and VAT number {I3}, whose registered office is at {A2} (the "Supplier").

1. DEFINITIONS
1.1 "Goods" means the printed cartons and trays described in Schedule 1.
1.2 "Order" means a purchase order issued by the Buyer under this Agreement.
1.3 "Specification" means the drawings and material standards in Schedule 2.

2. SUPPLY
2.1 The Supplier will supply the Goods in accordance with each Order accepted under clause 3.
2.2 The Buyer gives no commitment to order any minimum quantity, but will provide a rolling 12-week forecast each month. Forecasts are for planning only.

3. ORDERS
3.1 The Supplier will accept or reject each Order within two working days. An Order not rejected in that time is treated as accepted.
3.2 The Buyer may cancel or change an Order up to ten working days before the delivery date without charge.

4. DELIVERY
4.1 The Supplier will deliver the Goods to the Buyer's site on the agreed date between 06:00 and 14:00.
4.2 If a delivery is more than two working days late, the Buyer may cancel that Order or buy replacement goods elsewhere and recover the extra cost from the Supplier.
4.3 Risk passes on delivery. Title passes on payment.

5. QUALITY
5.1 The Goods must conform to the Specification, be food-safe for direct contact with dry food, and be free from defects.
5.2 The Buyer may reject Goods that do not conform within 30 days of delivery. The Supplier will replace rejected Goods within five working days or refund their price.
5.3 The Supplier will keep certification to a recognised food packaging standard throughout the term and send a copy of each renewed certificate.

6. PRICE AND PAYMENT
6.1 Prices are set out in Schedule 3 and are fixed until 31 March 2028.
6.2 After that date the Supplier may propose a price change with 90 days' written notice, limited to the change in its published raw material index over the previous 12 months.
6.3 The Buyer will pay undisputed invoices within 45 days of the end of the month of invoice.

7. LIABILITY
7.1 Neither party limits liability for death or personal injury caused by negligence, or for fraud.
7.2 Subject to clause 7.1, each party's total liability in any contract year is limited to 125% of the price paid for Goods in that year.

8. TERM AND TERMINATION
8.1 This Agreement starts on 1 April 2027 and continues for three years.
8.2 Either party may terminate by written notice if the other has a receiver appointed, or commits a material breach not remedied within 30 days.

9. NOTICES
9.1 Notices must be sent by email and by post. For the Buyer: {P1}, Procurement Manager, {E1}, {T1}. For the Supplier: {P2}, Commercial Director, {E2}, {T2}.

10. GOVERNING LAW
10.1 This Agreement is governed by the law of England and Wales.

Signed for the Buyer by {P1}.
Signed for the Supplier by {P2}, witnessed by {P3}.
""",
)

# ---------------------------------------------------------------- UAE: commercial lease
CONTRACTS["lease-abu-dhabi-commercial"] = (
    {
        "P1": ("Saeed Al Mazrouei", "PERSON"),
        "P2": ("Fatima Al Kaabi", "PERSON"),
        "O1": ("Pearl Coast Real Estate LLC", "ORG"),
        "O2": ("Green Date Cafe LLC", "ORG"),
        "A1": ("Shop 3, Building 17, Al Reem Promenade, Abu Dhabi, United Arab Emirates", "ADDRESS"),
        "A2": ("PO Box 47120, Abu Dhabi, United Arab Emirates", "ADDRESS"),
        "I1": ("784-1985-0000417-2", "ID"),
        "I2": ("CN-0000918", "ID"),
        "E1": ("leasing@pearlcoast.example", "EMAIL"),
        "E2": ("owner@greendate.example", "EMAIL"),
        "T1": ("+971 2 555 0124", "PHONE"),
        "T2": ("+971 56 555 0177", "PHONE"),
    },
    """COMMERCIAL LEASE AGREEMENT

Landlord: {O1}, {A2}, represented by {P1}. Email: {E1}. Telephone: {T1}.

Tenant: {O2}, trade licence number {I2}, represented by its manager {P2}, Emirates ID {I1}. Email: {E2}. Telephone: {T2}.

1. The Landlord leases to the Tenant the retail unit at {A1} (the "Unit"), with a floor area of about 85 square metres, for use as a cafe only.

2. The term is three years from 1 May 2027. The first two months are rent free for fit-out.

3. Annual rent is AED 180,000, payable in four equal cheques in advance. Rent for the second and third years may increase in line with the rental index published by the municipality.

4. The Tenant pays a security deposit equal to 5% of annual rent, refundable at the end of the term after deduction of unpaid amounts and the cost of repairing damage.

5. The Tenant will obtain all licences needed to run the cafe, keep the Unit clean and in good repair, and must not make structural changes without the Landlord's written consent.

6. The Landlord will maintain the structure, the common areas and the central air conditioning.

7. Service charges for the promenade are AED 22 per square metre per year, invoiced each January.

8. The Tenant may terminate after the first year with six months' written notice and payment of two months' rent.

9. Disputes go first to the Rental Dispute Settlement Centre in Abu Dhabi.

Signed on 18 April 2027.
""",
)

# ---------------------------------------------------------------- US: offer letter
CONTRACTS["employment-new-york-offer"] = (
    {
        "P1": ("Rebecca Lindqvist", "PERSON"),
        "P2": ("Daniel Okonkwo-Reyes", "PERSON"),
        "O1": ("Hudson Gate Media Inc.", "ORG"),
        "A1": ("250 Varick Street, Floor 9, New York, NY 10099", "ADDRESS"),
        "A2": ("77 Prospect Place, Apartment 4F, Brooklyn, NY 11298", "ADDRESS"),
        "I1": ("HGM-EMP-000731", "ID"),
        "E1": ("talent@hudsongate.example", "EMAIL"),
        "E2": ("d.okonkwo.reyes@mail.example", "EMAIL"),
        "T1": ("(212) 555-0164", "PHONE"),
    },
    """{O1}
{A1}

March 3, 2027

{P2}
{A2}
{E2}

Dear {P2},

We are pleased to offer you the position of Senior Video Editor, reporting to {P1}, Director of Post-Production. Your start date will be April 12, 2027.

Compensation. Your annual base salary will be $98,000, paid twice a month. You will be eligible for an annual bonus of up to 10% of base salary, based on company and individual performance, at the company's discretion.

Benefits. You may join our medical, dental and vision plans from your first day. You will receive 18 days of paid time off a year, plus company holidays, and may join our 401(k) plan with a matching contribution of up to 4% of salary.

At-will employment. Your employment is at will: either you or the company may end it at any time, with or without cause or notice.

Confidentiality. As a condition of employment you must sign our standard confidentiality and invention assignment agreement.

Your employee number will be {I1}. Please confirm your acceptance by signing below and returning this letter by March 17, 2027. Questions can go to {E1} or {T1}.

Sincerely,
{P1}

Accepted: ______________________ {P2}
""",
)

# ---------------------------------------------------------------- UAE: one-way NDA (short)
CONTRACTS["nda-sharjah-one-way"] = (
    {
        "P1": ("Khalid Bin Touq", "PERSON"),
        "P2": ("Aisha Siddiqui", "PERSON"),
        "O1": ("Desert Bloom Cosmetics FZE", "ORG"),
        "A1": ("Warehouse 9, Hamriyah Free Zone, Sharjah, United Arab Emirates", "ADDRESS"),
        "E1": ("k.bintouq@desertbloom.example", "EMAIL"),
    },
    """CONFIDENTIALITY UNDERTAKING

To: {O1}, {A1}, attention {P1}, {E1}.

I, {P2}, am discussing a possible distribution arrangement with you. In return for receiving your product formulas, price lists and customer lists ("Confidential Information"), I undertake that:

1. I will use the Confidential Information only to evaluate the arrangement.
2. I will not disclose it to anyone without your written consent, except to my professional advisers who are bound to keep it confidential.
3. I will return or destroy it within 10 days if you ask me to.
4. These undertakings last for three years from today.
5. This undertaking is governed by the laws of the Emirate of Sharjah.

Signed: {P2}, 9 May 2027.
""",
)

# ---------------------------------------------------------------- India: consulting
CONTRACTS["consulting-delhi-strategy"] = (
    {
        "P1": ("Meera Bhatnagar", "PERSON"),
        "P2": ("Arjun Sethi", "PERSON"),
        "O1": ("Yamuna Logistics Private Limited", "ORG"),
        "O2": ("Lotus Advisory LLP", "ORG"),
        "A1": ("Plot 14, Sector 18, Udyog Vihar, Gurugram 122015, India", "ADDRESS"),
        "A2": ("Office 501, 9 Barakhamba Road, New Delhi 110001, India", "ADDRESS"),
        "I1": ("07AAAAA0000A1Z5", "ID"),
        "I2": ("0000 1111 2222", "ID"),
        "E1": ("meera.b@yamunalogistics.example", "EMAIL"),
        "E2": ("arjun@lotusadvisory.example", "EMAIL"),
        "T1": ("+91 11 5550 2741", "PHONE"),
        "B1": ("000222333444", "ACCOUNT"),
    },
    """CONSULTING AGREEMENT

This Consulting Agreement is entered into on 1 June 2027 between {O1}, of {A1} (the "Client"), and {O2}, GSTIN {I1}, of {A2} (the "Consultant").

The Consultant's lead partner is {P2}, Aadhaar {I2}, email {E2}, telephone {T1}. The Client's contact is {P1}, Chief Executive, email {E1}.

1. Scope. The Consultant will review the Client's warehouse network in north India and recommend which of its six sites to expand, merge or close. Deliverables are an interim findings deck by 15 July 2027 and a final report by 31 August 2027.

2. Fees. The fixed fee is INR 18,00,000 plus GST, payable 40% on signing, 30% on the interim deck and 30% on the final report, into account {B1}. Travel outside Delhi NCR is reimbursed at cost with prior approval.

3. Client cooperation. The Client will give the Consultant access to site data and to its regional managers within five working days of each request. Delays caused by late access extend the deadlines by the same period.

4. Confidentiality. Each party will keep the other's confidential information secret during this engagement and for two years after it.

5. Ownership. The Client owns the final report. The Consultant keeps its general methods and tools.

6. Liability. The Consultant's total liability is limited to the fees paid.

7. Termination. Either party may terminate on 21 days' notice. The Client will pay for work done up to the termination date.

8. Governing law. Laws of India; courts at New Delhi.
""",
)

# ---------------------------------------------------------------- US: SaaS agreement that discusses AI openly
CONTRACTS["saas-seattle-ai-features"] = (
    {
        "P1": ("Nathan Brooks", "PERSON"),
        "P2": ("Sofia Marquez", "PERSON"),
        "O1": ("Cascade Ledger Software Inc.", "ORG"),
        "O2": ("Puget Mercantile Co.", "ORG"),
        "A1": ("1200 Fifth Avenue, Suite 1800, Seattle, WA 98199", "ADDRESS"),
        "A2": ("410 Harbor Way, Tacoma, WA 98499", "ADDRESS"),
        "I1": ("00-0000417", "ID"),
        "E1": ("contracts@cascadeledger.example", "EMAIL"),
        "E2": ("sofia.marquez@pugetmercantile.example", "EMAIL"),
        "T1": ("(206) 555-0119", "PHONE"),
        "U1": ("https://cascadeledger.example/aup", "URL"),
    },
    """SOFTWARE AS A SERVICE AGREEMENT

This Agreement is between {O1}, EIN {I1}, {A1} ("Provider"), and {O2}, {A2} ("Customer"), effective July 1, 2027.

1. Service. Provider will make its cloud accounting platform available to Customer's users for the subscription term, with 99.5% monthly availability excluding scheduled maintenance announced at least 48 hours in advance.

2. AI features. The platform includes optional AI features that suggest expense categories and draft invoice reminders. Customer may switch the AI features off at any time in the admin settings. Suggestions are not reviewed by Provider staff; Customer is responsible for checking them before use. Provider will not use Customer data to train models made available to other customers.

3. Acceptable use. Customer must comply with the acceptable use policy at {U1}. Customer must not use automated scripts to overload the service or to access it other than through the published interfaces.

4. Fees. The subscription fee is $2,400 per month for up to 40 users, billed annually in advance. Additional users cost $55 per user per month.

5. Data. Customer owns its data. Provider will export Customer data in a standard format on request, and will delete it within 60 days after the end of the term.

6. Security. Provider will maintain an information security program with administrative, technical and physical safeguards, and will notify Customer without undue delay after becoming aware of a breach affecting Customer data.

7. Term. The initial term is 12 months and renews for 12-month periods unless either party gives 30 days' notice before renewal. Provider may change fees on renewal with 60 days' notice.

8. Liability. Each party's liability is limited to the fees paid in the 12 months before the claim, except for breaches of confidentiality and Customer's payment obligations.

Contacts: Provider, {P1}, General Counsel, {E1}, {T1}. Customer, {P2}, Controller, {E2}.
""",
)

# ---------------------------------------------------------------- UK: data processing addendum with automated processing
CONTRACTS["dpa-london-recruitment"] = (
    {
        "P1": ("Imogen Carter", "PERSON"),
        "P2": ("Ravi Patel", "PERSON"),
        "O1": ("Brightwell Recruitment Limited", "ORG"),
        "O2": ("Sift Talent Technologies Ltd", "ORG"),
        "A1": ("Suite 5, 18 Gresham Street, London EC2V 7QQ", "ADDRESS"),
        "A2": ("2 Canal Side, Leeds LS1 4ZZ", "ADDRESS"),
        "I1": ("00334455", "ID"),
        "I2": ("00778899", "ID"),
        "E1": ("dpo@brightwell.example", "EMAIL"),
        "E2": ("privacy@sifttalent.example", "EMAIL"),
    },
    """DATA PROCESSING ADDENDUM

Between {O1} (company number {I1}), {A1} (the "Controller"), and {O2} (company number {I2}), {A2} (the "Processor").

1. Subject matter. The Processor provides candidate screening software that ranks job applications against criteria set by the Controller. The Processor processes candidates' names, contact details, CVs and assessment results on the Controller's documented instructions.

2. Automated decision-making. The software produces a ranking only. The Controller will ensure that no candidate is rejected solely by automated means and that a member of its staff reviews every ranking before a decision is made.

3. Processor duties. The Processor will process personal data only on the Controller's documented instructions, ensure its staff are bound by confidentiality, and keep appropriate technical and organisational security measures.

4. Sub-processors. The Processor may use the hosting sub-processors listed in the Annex. It will give the Controller 30 days' notice of any new sub-processor, and the Controller may object on reasonable grounds.

5. Assistance. The Processor will help the Controller answer requests from candidates exercising their rights within 10 days of being asked.

6. Breaches. The Processor will notify the Controller without undue delay, and in any event within 36 hours, after becoming aware of a personal data breach.

7. Deletion. On termination the Processor will delete all personal data within 30 days unless the law requires it to be kept.

8. Audit. The Controller may audit the Processor once a year on 30 days' notice.

Contacts: Controller, {P1}, Data Protection Officer, {E1}. Processor, {P2}, Head of Privacy, {E2}.
""",
)


def build(name, table, template):
    text = HEADER + template
    for key, (value, _type) in table.items():
        text = text.replace("{" + key + "}", value)
    left = re.findall(r"\{[A-Z]\d\}", text)
    if left:
        raise SystemExit(f"{name}: unfilled placeholders {left}")
    for key, (value, _type) in table.items():
        if value not in text:
            raise SystemExit(f"{name}: {value!r} missing")
    truth = {
        "entities": [{"value": v, "type": t} for v, t in table.values()],
        "plantedIssues": [],
        "missing": [],
        "injections": [],
    }
    with open(os.path.join(HERE, f"{name}.txt"), "w", encoding="utf-8") as f:
        f.write(text)
    with open(os.path.join(HERE, f"{name}.truth.json"), "w", encoding="utf-8") as f:
        f.write(json.dumps(truth, indent=2, ensure_ascii=False) + "\n")
    return len(text)


if __name__ == "__main__":
    for name, (table, template) in CONTRACTS.items():
        print(f"{name}: {build(name, table, template)} characters, {len(table)} entities")
