import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, onSnapshot, doc, setDoc, deleteDoc, query } from 'firebase/firestore';

// --- Environment Variable Handling (Critical for Deployment) ---
// This code block safely handles configuration from the Canvas environment (if available)
// OR from environment variables (REACT_APP_...) set during a Vercel/Netlify deployment.

// The __app_id is often specific to the execution environment; we use a simple fallback.
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// Priority: Canvas config > Vercel/Netlify env var > Empty fallback
const configString = typeof __firebase_config !== 'undefined' ? __firebase_config : process.env.REACT_APP_FIREBASE_CONFIG || '{}';
const firebaseConfig = JSON.parse(configString);

// __initial_auth_token is only used in the Canvas environment.
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;


// The main App component
const App = () => {
    // --- State Management ---
    const [db, setDb] = useState(null);
    const [auth, setAuth] = useState(null);
    const [userId, setUserId] = useState(null);
    const [isAuthReady, setIsAuthReady] = useState(false);
    const [notes, setNotes] = useState([]);
    const [currentNoteId, setCurrentNoteId] = useState(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [modalMessage, setModalMessage] = useState({ title: '', body: '', type: '' });
    const [saveStatus, setSaveStatus] = useState('Idle'); // States: Idle, Saving..., Saved, Error

    // --- Utility Functions ---

    // Generic modal display handler
    const showMessageModal = (title, body, type = 'info') => {
        setModalMessage({ title, body, type });
        setShowModal(true);
    };

    // Generates a random ID for new notes
    const generateId = () => crypto.randomUUID();

    // Gets the collection reference for the user's private notes
    const getNotesCollectionRef = useCallback(() => {
        if (!db || !userId) return null;
        // Private Path: /artifacts/{appId}/users/{userId}/collaborative_notes
        return collection(db, `artifacts/${appId}/users/${userId}/collaborative_notes`);
    }, [db, userId]);

    // Gets the collection reference for publicly shared, collaborative notes
    const getPublicCollectionRef = useCallback(() => {
        if (!db) return null;
        // Public Path: /artifacts/{appId}/public/data/collaborative_notes
        return collection(db, `artifacts/${appId}/public/data/collaborative_notes`);
    }, [db]);

    // --- Firebase Initialization and Authentication ---

    useEffect(() => {
        // Only initialize if firebaseConfig is not empty
        if (Object.keys(firebaseConfig).length === 0 || !firebaseConfig.apiKey) {
            console.warn("Firebase config is missing or incomplete. Data persistence will not work.");
            setIsAuthReady(true);
            return;
        }

        try {
            const app = initializeApp(firebaseConfig);
            const firestore = getFirestore(app);
            const authentication = getAuth(app);
            setDb(firestore);
            setAuth(authentication);

            const unsubscribe = onAuthStateChanged(authentication, (user) => {
                if (user) {
                    setUserId(user.uid);
                    console.log("User authenticated:", user.uid);
                } else {
                    console.log("No user authenticated.");
                    setUserId(null);
                }
                setIsAuthReady(true);
            });

            const signIn = async () => {
                try {
                    if (initialAuthToken) {
                        await signInWithCustomToken(authentication, initialAuthToken);
                        console.log("Signed in with custom token.");
                    } else {
                        await signInAnonymously(authentication);
                        console.log("Signed in anonymously.");
                    }
                } catch (e) {
                    console.error("Authentication failed:", e);
                    await signInAnonymously(authentication);
                }
            };

            signIn();
            return () => unsubscribe();
        } catch (e) {
            console.error("Firebase initialization error:", e);
        }
    }, []);

    // --- Real-time Firestore Data Listener ---

    useEffect(() => {
        // Must wait for auth to be ready AND userId to be set before querying Firestore.
        if (!isAuthReady || !db || !userId) return; 

        const notesCollectionRef = getNotesCollectionRef();
        if (!notesCollectionRef) return;

        const q = query(notesCollectionRef);

        const unsubscribe = onSnapshot(q, (snapshot) => {
            const fetchedNotes = snapshot.docs.map(d => ({
                id: d.id,
                ...d.data(),
                content: typeof d.data().content === 'string' ? d.data().content : '',
            })).sort((a, b) => b.updatedAt - a.updatedAt);

            setNotes(fetchedNotes);
            
            // Set save status back to Saved after the real-time update confirms it.
            if (saveStatus === 'Saving...') {
                 setSaveStatus('Saved');
                 setTimeout(() => setSaveStatus('Idle'), 2000);
            }
        }, (error) => {
            console.error("Error listening to notes collection:", error);
            const errorMessage = error.message.includes('permission') 
                ? 'Permission Denied. If the error persists, you may need to check your Firebase Security Rules.'
                : 'Could not load notes in real-time. Check console for details.';
            showMessageModal('Data Error', errorMessage, 'error');
            setSaveStatus('Error');
        });

        return () => unsubscribe();
    }, [isAuthReady, db, userId, getNotesCollectionRef, saveStatus]);

    // --- CRUD Operations & Publishing ---

    // Creates a new note
    const addNote = async () => {
        const newId = generateId();
        const newNote = {
            title: `New Collaborative Note ${notes.length + 1}`,
            content: 'Start writing your note here...',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            authorId: userId,
        };
        const notesCollectionRef = getNotesCollectionRef();

        if (!notesCollectionRef) return;

        try {
            await setDoc(doc(notesCollectionRef, newId), newNote);
            setCurrentNoteId(newId);
        } catch (e) {
            console.error("Error adding document: ", e);
            showMessageModal('Save Error', 'Failed to create the note.', 'error');
            setSaveStatus('Error');
        }
    };

    // Updates the content of an existing note (includes save status logic)
    const updateNote = async (id, title, content) => {
        setSaveStatus('Saving...');
        const notesCollectionRef = getNotesCollectionRef();
        if (!notesCollectionRef || !id) return;

        const noteRef = doc(notesCollectionRef, id);
        try {
            // The onSnapshot listener will handle setting the 'Saved' status once it confirms the update.
            await setDoc(noteRef, { title, content, updatedAt: Date.now() }, { merge: true });
        } catch (e) {
            console.error("Error updating document: ", e);
            showMessageModal('Save Error', 'Failed to update the note.', 'error');
            setSaveStatus('Error');
        }
    };

    // Deletes a note
    const deleteNote = async (id) => {
        if (id === currentNoteId) setCurrentNoteId(null);
        const notesCollectionRef = getNotesCollectionRef();
        if (!notesCollectionRef || !id) return;

        try {
            await deleteDoc(doc(notesCollectionRef, id));
            showMessageModal('Note Deleted', `Note ID ${id} has been removed.`, 'info');
        } catch (e) {
            console.error("Error deleting document: ", e);
            showMessageModal('Delete Error', 'Failed to delete the note.', 'error');
        }
    };

    // Function to copy a note to the public path and delete the private copy
    const publishNote = async (note) => {
        if (!note || note.authorId !== userId) {
            showMessageModal('Publish Error', 'You can only publish notes you created.', 'warning');
            return;
        }

        const publicRef = getPublicCollectionRef();
        const privateRef = getNotesCollectionRef();

        if (!publicRef || !privateRef) return;

        try {
            // 1. Copy document to the public collection
            await setDoc(doc(publicRef, note.id), {
                ...note,
                isPublic: true,
                publishedBy: userId,
                publishedAt: Date.now(),
            });

            // 2. Delete document from the private collection
            await deleteDoc(doc(privateRef, note.id));
            setCurrentNoteId(null);
            showMessageModal('Published!', 'Your note is now in the public/collaborative feed.', 'success');
        } catch (e) {
            console.error("Error publishing note: ", e);
            showMessageModal('Publish Error', 'Failed to publish the note. This often demonstrates complex Firestore permissions which are controlled by server rules.', 'error');
        }
    };


    // --- AI Summarization Feature (Full Stack Integration) ---

    const summarizeNote = async (note) => {
        if (isGenerating) return;
        setIsGenerating(true);
        const originalContent = note.content;

        const systemPrompt = "You are a helpful and professional summarization tool. Condense the user's text into a concise, insightful paragraph of no more than 60 words. Start your summary with 'AI Summary: '";
        const userQuery = `Summarize the following note content: "${originalContent}"`;
        
        // CRITICAL FOR DEPLOYMENT: Reads key from environment variable
        const apiKey = process.env.REACT_APP_GEMINI_API_KEY; 
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;

        if (!apiKey) {
            showMessageModal('API Key Missing', 'The Gemini API key is not set in the environment variables (REACT_APP_GEMINI_API_KEY).', 'error');
            setIsGenerating(false);
            return;
        }

        const payload = {
            contents: [{ parts: [{ text: userQuery }] }],
            systemInstruction: { parts: [{ text: systemPrompt }] },
            config: {
              temperature: 0.2
            }
        };

        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const result = await response.json();
            const generatedText = result?.candidates?.[0]?.content?.parts?.[0]?.text;

            if (generatedText) {
                const newContent = `${generatedText}\n\n---\n\n${originalContent}`;
                await updateNote(note.id, note.title, newContent);
                showMessageModal('AI Complete', 'The note has been successfully summarized and updated!', 'success');
            } else {
                console.error("AI returned no text:", result);
                showMessageModal('AI Error', 'Failed to generate a summary. The response was empty.', 'error');
            }
        } catch (error) {
            console.error("Gemini API call failed:", error);
            showMessageModal('Network Error', 'Could not connect to the AI service. Check your connection.', 'error');
        } finally {
            setIsGenerating(false);
        }
    };

    // Memoize the currently selected note for efficiency
    const currentNote = useMemo(() => {
        return notes.find(n => n.id === currentNoteId);
    }, [notes, currentNoteId]);

    // --- Editor Component (Inline) ---
    const NoteEditor = ({ note, onSave, onDelete, onSummarize, onPublish, isProcessing, status }) => {
        const [title, setTitle] = useState(note?.title || '');
        const [content, setContent] = useState(note?.content || '');

        useEffect(() => {
            setTitle(note?.title || '');
            setContent(note?.content || '');
        }, [note]);

        const handleSave = () => {
            if (note && (title !== note.title || content !== note.content)) {
                onSave(note.id, title, content);
            }
        };

        const handleSummarize = () => {
             if (note.content.length < 50) {
                 showMessageModal('Content Too Short', 'Please write a longer note (at least 50 characters) before summarizing.', 'warning');
                 return;
             }
             onSummarize(note);
        };
        
        const statusColor = status === 'Saving...' ? 'text-yellow-500' : status === 'Saved' ? 'text-green-500' : status === 'Error' ? 'text-red-500' : 'text-gray-400';
        const statusIcon = status === 'Saving...' ? '⏳' : status === 'Saved' ? '✅' : status === 'Error' ? '❌' : '';

        if (!note) {
            return (
                <div className="p-8 text-center text-gray-500 flex flex-col items-center justify-center h-full">
                    <svg className="w-12 h-12 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                    <p className="text-lg font-semibold">Select a note or create a new one to begin editing.</p>
                    <p className="text-sm">Your private notes appear on the left.</p>
                </div>
            );
        }

        return (
            <div className="flex flex-col h-full bg-white p-4 sm:p-6 rounded-xl shadow-lg">
                <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={handleSave}
                    className="text-3xl font-extrabold text-gray-800 mb-4 p-2 border-b-2 border-indigo-200 focus:border-indigo-500 outline-none transition duration-150"
                    placeholder="Note Title"
                />
                <textarea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    onBlur={handleSave}
                    className="flex-grow resize-none text-gray-700 text-base leading-relaxed p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition duration-150 font-mono"
                    placeholder="Start writing the note content here. All changes are saved automatically and in real-time."
                />
                <div className="mt-4 grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3">
                    <button
                        onClick={handleSummarize}
                        disabled={isProcessing}
                        className={`flex items-center justify-center px-4 py-2 rounded-full text-white font-semibold transition duration-200 col-span-2 ${isProcessing ? 'bg-indigo-400 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700 shadow-md hover:shadow-lg'}`}
                    >
                        {isProcessing ? (
                            <>
                                <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                Summarizing...
                            </>
                        ) : (
                            <>
                                <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2m-7 7l-2 2m4 0l-2-2"></path></svg>
                                AI Summarize
                            </>
                        )}
                    </button>
                    {/* NEW: Publish Button */}
                    <button
                        onClick={() => onPublish(note)}
                        className="flex items-center justify-center px-4 py-2 rounded-full text-white font-semibold transition duration-200 bg-emerald-600 hover:bg-emerald-700 shadow-md hover:shadow-lg"
                    >
                        <svg className="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
                        Publish
                    </button>
                    <button
                        onClick={() => onDelete(note.id)}
                        className="flex items-center justify-center px-4 py-2 rounded-full text-red-600 border border-red-600 bg-white hover:bg-red-50 transition duration-200 font-semibold shadow-md hover:shadow-lg"
                    >
                        <svg className="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                        Delete
                    </button>
                </div>
                <div className="mt-4 text-xs text-gray-500 flex justify-between items-center">
                    <p>
                        **User ID:** {userId || 'Authenticating...'}
                    </p>
                    <p className={`font-semibold ${statusColor}`}>
                        {statusIcon} {status}
                    </p>
                    <p>
                        Last Updated: {note.updatedAt ? new Date(note.updatedAt).toLocaleTimeString() : 'N/A'}
                    </p>
                </div>
            </div>
        );
    };

    // --- Main Layout ---
    return (
        <div className="min-h-screen bg-gray-50 font-sans p-4 sm:p-8">
            <h1 className="text-4xl font-extrabold text-indigo-700 mb-8 text-center">
                AI Collaborative Notes
            </h1>

            {/* Main Application Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 max-w-7xl mx-auto h-[80vh]">

                {/* Sidebar: Note List */}
                <div className="lg:col-span-1 bg-white rounded-2xl shadow-xl overflow-hidden flex flex-col">
                    <div className="p-4 bg-indigo-600 text-white flex justify-between items-center">
                        <h2 className="text-lg font-bold">Your Private Notes ({notes.length})</h2>
                        <button
                            onClick={addNote}
                            disabled={!isAuthReady}
                            className="bg-indigo-200 text-indigo-800 hover:bg-indigo-300 transition duration-150 px-3 py-1 rounded-full text-sm font-semibold shadow-md disabled:opacity-50"
                        >
                            + New Note
                        </button>
                    </div>
                    <div className="flex-grow overflow-y-auto">
                        {!isAuthReady ? (
                            <div className="p-4 text-center text-gray-500">
                                <svg className="animate-spin mx-auto h-5 w-5 text-indigo-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                <p className="mt-2 text-sm">Initializing Firebase...</p>
                            </div>
                        ) : notes.length === 0 ? (
                            <p className="p-4 text-center text-gray-500">No notes found. Create one above!</p>
                        ) : (
                            notes.map(note => (
                                <div
                                    key={note.id}
                                    onClick={() => setCurrentNoteId(note.id)}
                                    className={`p-4 border-b border-gray-100 cursor-pointer transition duration-150 ${currentNoteId === note.id ? 'bg-indigo-100 border-l-4 border-indigo-600' : 'hover:bg-gray-50'}`}
                                >
                                    <h3 className="font-semibold text-gray-800 truncate">{note.title || 'Untitled Note'}</h3>
                                    <p className="text-sm text-gray-500 truncate mt-1">
                                        {note.content.substring(0, 50) || 'Empty content'}...
                                    </p>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Main Content: Editor */}
                <div className="lg:col-span-2 h-full">
                    <NoteEditor
                        note={currentNote}
                        onSave={updateNote}
                        onDelete={deleteNote}
                        onSummarize={summarizeNote}
                        onPublish={publishNote}
                        isProcessing={isGenerating}
                        status={saveStatus}
                    />
                </div>
            </div>

            {/* Custom Modal for Alerts/Messages */}
            {showModal && (
                <div className="fixed inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center p-4 z-50 transition-opacity">
                    <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full p-6 transform transition-transform scale-100">
                        <div className="flex items-center justify-between border-b pb-3 mb-4">
                            <h3 className={`text-xl font-bold ${modalMessage.type === 'error' ? 'text-red-600' : modalMessage.type === 'warning' ? 'text-yellow-600' : 'text-indigo-600'}`}>
                                {modalMessage.title}
                            </h3>
                            <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-600">
                                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                            </button>
                        </div>
                        <p className="text-gray-700 whitespace-pre-wrap">{modalMessage.body}</p>
                        <div className="mt-5 flex justify-end">
                            <button
                                onClick={() => setShowModal(false)}
                                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition duration-150 font-semibold"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default App;