import React, { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  MapPin,
  ShieldAlert,
  Upload
} from 'lucide-react';
import ComplaintMiniMap from '../map/ComplaintMiniMap';
import WebcamCaptureModal from './WebcamCaptureModal';
import { useResolutionFlow } from '../../hooks/useResolutionFlow';

/**
 * Shared Ward Resolution Proof Modal with AI Photo Audit & Geo-Fence Validation.
 */
export default function ResolutionProofModal({ ticket, onClose, onSubmit }) {
  const [isLiveCameraOpen, setIsLiveCameraOpen] = useState(false);
  const camInputRef = useRef(null);
  const uploadInputRef = useRef(null);
  const flow = useResolutionFlow();

  useEffect(() => {
    flow.reset();
  }, [ticket?.id]);

  if (!ticket || typeof document === 'undefined') return null;

  const handleConfirm = async () => {
    if (flow.isBlocked || flow.isAiAuditing || flow.isResolving) return;
    const ok = await flow.submit(async (photo) => {
      await onSubmit(ticket.id, photo);
    });
    if (ok) onClose();
  };

  return (
    <>
      {createPortal(
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(15, 23, 42, 0.7)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px'
          }}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              maxWidth: '520px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
              maxHeight: '92vh',
              overflowY: 'auto'
            }}
          >
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 6px 0', color: '#0F172A' }}>
              Upload Field Proof & Complete Repair
            </h3>
            <p style={{ fontSize: '0.82rem', color: '#64748B', margin: '0 0 16px 0' }}>
              Ticket <strong>{ticket.id}</strong>: {ticket.title}
            </p>

            {flow.geofenceWarning && (
              <div style={{ background: '#FEF2F2', border: '1.5px solid #FCA5A5', color: '#B91C1C', padding: '10px 14px', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 600, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span>{flow.geofenceWarning}</span>
              </div>
            )}

            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <MapPin size={13} color="#1D4ED8" />
                <span>Grievance Site: {ticket.address}</span>
              </div>
              <ComplaintMiniMap
                coords={ticket.coords}
                status={ticket.status}
                priorityScore={ticket.priorityScore}
                height="120px"
              />
            </div>

            <input
              type="file"
              ref={camInputRef}
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={(e) => flow.handleFileChange(e, ticket)}
            />
            <input
              type="file"
              ref={uploadInputRef}
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => flow.handleFileChange(e, ticket)}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '14px' }}>
              <button
                type="button"
                onClick={() => setIsLiveCameraOpen(true)}
                style={{
                  background: '#1E3A5F',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '10px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer'
                }}
              >
                <Camera size={16} /> Take Photo
              </button>

              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                style={{
                  background: '#FFFFFF',
                  border: '1.5px solid #CBD5E1',
                  color: '#1E293B',
                  borderRadius: '8px',
                  padding: '10px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer'
                }}
              >
                <Upload size={16} /> Upload Photo
              </button>
            </div>

            <div style={{ borderRadius: '10px', overflow: 'hidden', height: '200px', background: '#F1F5F9', border: '1px solid #E2E8F0', marginBottom: '14px' }}>
              <img
                src={flow.photo || 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=800&q=80'}
                alt="Post repair preview"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </div>

            {flow.isAiAuditing && (
              <div style={{ background: '#EFF6FF', border: '1.5px solid #93C5FD', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '10px', color: '#1E40AF', marginBottom: '14px', fontSize: '0.82rem', fontWeight: 700 }}>
                <Loader2 size={18} className="animate-spin" />
                <span>AI Vision Engine Auditing After-Repair Photo...</span>
              </div>
            )}

            {flow.isBlocked && flow.auditResult && (
              <div style={{ background: '#FEF2F2', border: '2px solid #EF4444', borderRadius: '10px', padding: '12px 14px', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#DC2626', fontWeight: 800, fontSize: '0.84rem', marginBottom: '4px' }}>
                  <ShieldAlert size={16} />
                  <span>AI Audit Rejected: {flow.auditResult.detectedSubject || 'Invalid Photo'}</span>
                </div>
                <div style={{ fontSize: '0.78rem', color: '#B91C1C' }}>{flow.auditResult.reason}</div>
              </div>
            )}

            {flow.phase === 'ready' && flow.auditResult && (
              <div style={{ background: '#F0FDF4', border: '1.5px solid #86EFAC', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px', fontSize: '0.8rem', fontWeight: 700, color: '#166534' }}>
                <CheckCircle2 size={18} color="#16A34A" />
                <span>AI Resolution Audit Passed ({flow.auditResult.confidence || '95.4%'})</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: '1px solid #CBD5E1',
                  borderRadius: '10px',
                  padding: '12px',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  color: '#64748B',
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={flow.isBlocked || flow.isAiAuditing || flow.isResolving}
                style={{
                  flex: 2,
                  background: flow.isBlocked ? '#DC2626' : (flow.isAiAuditing || flow.isResolving) ? '#94A3B8' : '#059669',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '12px',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  color: '#FFFFFF',
                  cursor: (flow.isBlocked || flow.isAiAuditing || flow.isResolving) ? 'not-allowed' : 'pointer',
                  boxShadow: '0 4px 10px rgba(5, 150, 105, 0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                <Check size={16} />
                <span>
                  {flow.isBlocked
                    ? 'Blocked by AI Audit'
                    : flow.isAiAuditing
                    ? 'Auditing Photo...'
                    : flow.isResolving
                    ? 'Submitting...'
                    : 'Submit Proof & Mark Resolved'}
                </span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <WebcamCaptureModal
        isOpen={isLiveCameraOpen}
        onClose={() => setIsLiveCameraOpen(false)}
        title={`Live Resolution Photo Proof • Ticket ${ticket?.id || ''}`}
        onPhotoCaptured={(dataUrl) => flow.processPhoto(dataUrl, ticket)}
      />
    </>
  );
}
