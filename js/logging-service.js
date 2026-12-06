// js/logging-service.js
// Centralized logging system for Mount Kiwi

import { db } from './firebase-config.js';
import {
  collection,
  addDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  serverTimestamp,
  deleteDoc,
  doc
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const LOGS_COLLECTION = 'system_logs';
const logsCol = collection(db, LOGS_COLLECTION);

// Log types
export const LOG_TYPES = {
  ACCESS: 'access',
  ORDER: 'order',
  SYSTEM: 'system',
  ERROR: 'error'
};

// Get basic user/session info
function getUserInfo() {
  return {
    userAgent: navigator.userAgent,
    timestamp: new Date().toISOString(),
    sessionId: getSessionId(),
    ip: 'unknown', // Would need server-side to get real IP
  };
}

function getSessionId() {
  let sessionId = sessionStorage.getItem('mk-session-id');
  if (!sessionId) {
    sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    sessionStorage.setItem('mk-session-id', sessionId);
  }
  return sessionId;
}

/**
 * Log an event to Firestore
 * @param {string} type - LOG_TYPES value
 * @param {string} action - What action was performed
 * @param {Object} details - Additional details about the event
 * @param {string} orderId - Optional order ID if related to an order
 */
export async function logEvent(type, action, details = {}, orderId = null) {
  try {
    await addDoc(logsCol, makeLogEntry(type, action, details, orderId));
    console.log(`[LOG] ${type}: ${action}`, details);
    return true;
  } catch (error) {
    console.error('Failed to log event:', error);
    return false;
  }
}

function makeLogEntry(type, action, details, orderId) {
  return { type, action, details, orderId, ...getUserInfo(), timestamp: serverTimestamp(), createdAt: new Date() };
}

// Subscribe to the selected page using the same filters as the table.
export function subscribeLogs(filters, onLogs, onError) {
  let q = query(logsCol);

  // Apply filters
  if (filters.type && filters.type !== 'all') {
    q = query(q, where('type', '==', filters.type));
  }

  if (filters.dateFrom) {
    const fromDate = new Date(filters.dateFrom + 'T00:00:00');
    q = query(q, where('createdAt', '>=', fromDate));
  }

  if (filters.dateTo) {
    const toDate = new Date(filters.dateTo + 'T00:00:00');
    toDate.setHours(23, 59, 59, 999); // End of day
    q = query(q, where('createdAt', '<=', toDate));
  }

  // Apply sorting
  const sortField = 'createdAt';
  const sortDirection = filters.sortOrder === 'oldest' ? 'asc' : 'desc';
  q = query(q, orderBy(sortField, sortDirection));

  // Apply pagination
  if (filters.pageSize) {
    q = query(q, limit(parseInt(filters.pageSize)));
  }

  if (filters.lastDoc) {
    q = query(q, startAfter(filters.lastDoc));
  }

  return onSnapshot(q, snapshot => {
    const logs = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      // Convert Firestore timestamp to regular date for display
      timestamp: doc.data().timestamp?.toDate?.() || doc.data().createdAt
    }));

    onLogs({
      logs,
      lastDoc: snapshot.docs[snapshot.docs.length - 1],
      hasMore: snapshot.docs.length === (filters.pageSize || 50)
    });
  }, onError);
}

/**
 * Delete old logs (older than specified days)
 */
export async function cleanupOldLogs(daysToKeep = 90) {
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

    const q = query(
      logsCol, 
      where('createdAt', '<', cutoffDate),
      limit(100) // Delete in batches
    );

    const snapshot = await getDocs(q);
    const deletePromises = snapshot.docs.map(docSnap => 
      deleteDoc(doc(db, LOGS_COLLECTION, docSnap.id))
    );

    await Promise.all(deletePromises);
    
    await logEvent(LOG_TYPES.SYSTEM, 'cleanup_logs', {
      deletedCount: snapshot.docs.length,
      cutoffDate: cutoffDate.toISOString()
    });

    return snapshot.docs.length;
  } catch (error) {
    console.error('Failed to cleanup logs:', error);
    return 0;
  }
}

// Convenience functions for common log types
export const Logger = {
  access: (action, details, orderId) => logEvent(LOG_TYPES.ACCESS, action, details, orderId),
  order: (action, details, orderId) => logEvent(LOG_TYPES.ORDER, action, details, orderId),
  system: (action, details) => logEvent(LOG_TYPES.SYSTEM, action, details),
  error: (action, details) => logEvent(LOG_TYPES.ERROR, action, details)
};
