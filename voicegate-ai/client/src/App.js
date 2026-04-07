import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import VoiceAgent from './pages/VoiceAgent';
import Dashboard from './pages/Dashboard';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<VoiceAgent />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
