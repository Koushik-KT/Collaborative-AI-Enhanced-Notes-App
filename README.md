# 🧠 AI Collaborative Notes: A Full-Stack Resume Project

This project is a single-page, responsive web application (SPA) built with **React** that simulates a full-stack environment using **Firebase Firestore** for real-time data persistence and the **Google Gemini API** for an advanced AI feature.

It demonstrates core full-stack competencies, including real-time CRUD operations, complex API integration, and user-level data segmentation.

---

## 🚀 Key Features and Technologies

| Feature            | Technology / Concept           | Resume Talking Point                                                                 |
|-------------------|--------------------------------|-------------------------------------------------------------------------------------|
| Frontend           | React, Tailwind CSS            | Modern, responsive, and maintainable user interface development.                   |
| Real-time DB       | Firebase Firestore             | Implementation of `onSnapshot` listeners for immediate data synchronization and collaborative experience. |
| Authentication     | Firebase Auth (Anonymous/Custom) | Handling user state, authentication readiness, and utilizing user IDs (`userId`) for data security. |
| AI Integration     | Google Gemini API (via Fetch)  | Demonstrated ability to integrate external RESTful services, manage asynchronous operations, and add dynamic, value-added features. |
| Data Flow          | Private vs. Public Collections | Implementation of a Publish feature to securely move data from a user's private collection (`/users/{userId}/...`) to a public/shared collection (`/public/data/...`). |
| UX Enhancement     | Real-time Save Status          | Improved user experience by providing instant feedback on save progress (Saving..., Saved, Error). |

---

## 🛠️ Setup and Deployment

This project uses **create-react-app** scripts and is designed for easy deployment to platforms like **Vercel** or **Netlify**.

### Local Installation

Clone the Repository:

```bash
git clone [YOUR_REPO_URL]
cd ai-collaborative-notes-app
```

Install Dependencies:

```bash
npm install
# or
yarn install
```

Start the Application:

```bash
npm start
```

### Live Deployment (Vercel/Netlify)

The application requires two sensitive credentials to be set as Environment Variables in your hosting platform's dashboard:

- Variable Name ------------| Description
- REACT_APP_FIREBASE_CONFIG | The full JSON string of your Firebase Web App configuration.
- REACT_APP_GEMINI_API_KEY | Your Google Gemini API key, used for the summarization service.

- The src/App.jsx file is pre-configured to read these variables using process.env.
