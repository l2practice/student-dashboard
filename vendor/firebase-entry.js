export { initializeApp } from 'firebase/app';
export { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
export { getFirestore, initializeFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, orderBy, limit, serverTimestamp, arrayUnion, arrayRemove, writeBatch, Timestamp, increment } from 'firebase/firestore';
