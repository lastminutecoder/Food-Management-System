🍽️ Smart Food Management System

DBMS Sessional Project — Demonstrated using BAUST National CSE Fest 2027 as a live operational use case.

A centralized, real-time meal token verification and multi-counter logistics platform built to eliminate duplicate meal redemptions, streamline VIP/Judge fast-track clearance, and maintain strict Role-Based Access Control (RBAC) across event distribution counters.

🔗 Live Deployment: food-management-system-dev-q3.vercel.app

✨ Core Features

🔐 Authentication & Role Governance

Locked First-Time Super Admin Setup: On initial deployment, the system checks Firestore for an existing Super Admin. Once the first Super Admin registers, the sign-up portal is permanently locked to prevent unauthorized privilege escalation.

Strict Whitelist RBAC: Supports Email/Password and Google Sign-In via Firebase Authentication. Unregistered emails are automatically blocked (Access Denied) unless explicitly provisioned by the Super Admin.

Role-Based Dashboards: Tailored access views for Super Admin, Event Manager, and Counter Operators.

Verified Password Recovery: Validates staff registration in Firestore before triggering official Firebase password reset emails.

🎫 Token & Counter Operations

Single-Use Atomic QR Lock: Each attendee receives a unique token ID. Upon scanning, the token status immediately switches from UNUSED to REDEEMED, preventing duplicate claims—even if multiple participants share the same name.

VIP & Judge Fast-Track: Priority clearance workflow for faculty, judges, and special guests.

Offline-Ready Verification: Uses local browser caching so counter operators can continue scanning tokens seamlessly during temporary network drops, automatically syncing when connectivity returns.

Real-Time Audit Logs: Every login, token redemption, and administrative action is recorded with actor UID, role, timestamp, and IP details.

⚙️ System Working Procedure

System Initialization: The Super Admin completes the one-time setup and provisions authorized staff emails and counter roles in Firestore.

Token Issuance: Participants are registered with unique identifiers and issued digital or printed QR meal passes.

Counter Scanning: At food distribution desks, Counter Operators scan attendee QR codes using the built-in HTML5 camera scanner.

Validation & Atomic Lock: The system verifies token validity, locks it atomically in Firestore (REDEEMED), and flags any rescan attempts with the exact redemption timestamp and counter location.

🛠️ Tech Stack

Frontend: React, TypeScript, Tailwind CSS, HTML5 QR Code Scanner

Backend & Database: Firebase Authentication, Cloud Firestore (NoSQL), Firestore Security Rules

Hosting & CI/CD: GitHub & Vercel (Automated deployments)

🚀 Local Setup & Installation

Clone the repository:

git clone https://github.com/lastminutecoder/Food-Management-System.git
cd Food-Management-System


Install dependencies:

npm install


Configure Environment Variables:
Create a .env file in the root directory and add your Firebase project credentials:

VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_auth_domain
VITE_FIREBASE_PROJECT_ID=food-management-system-feff3
VITE_FIREBASE_STORAGE_BUCKET=your_storage_bucket
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id


Run the development server:

npm run dev


🔮 Future Upgradation Roadmap

Automated Email/SMS Token Dispatch: Integrate transactional messaging APIs to send QR passes directly to participants' phones/inboxes.

Multi-Meal Time Slots: Support time-bound Breakfast, Lunch, and Snack states on a single multi-day event QR pass.

Dietary Preference Tagging: Track Halal, Vegetarian, and Allergy flags for accurate catering inventory forecasting.

Installable PWA Scanner: Package the counter scanner as a standalone Progressive Web App for faster camera initialization.

👨‍💻 Author

Name: Md. Fahimur Rahman Khan Fahim

Student ID: 0802510405101022

Course: Database Management System (DBMS) Sessional

Institution: Bangladesh Army University of Science and Technology (BAUST),Saidpur Cantonment,Nilphamari.
