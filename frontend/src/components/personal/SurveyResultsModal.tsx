import { useState, useEffect } from 'react';
import { X, ChevronDown, ChevronRight } from 'lucide-react';
import SurveyRecipientsPanel from './SurveyRecipientsPanel';
import {
  getSurveyResults,
  getSurveyIndividualResults,
  type SurveyResults,
  type SurveyIndividualResults,
  type SurveyIndividualResponse,
} from '../../services/personal.service';

interface Props {
  surveyId: number;
  onClose: () => void;
  /** Se llama cuando cambian los destinatarios, para refrescar el listado. */
  onChanged?: () => void;
}

function formatAnswerValue(answer: { valueText: string | null; valueJson: unknown; questionId: number }, questionType: string): string {
  if (questionType === 'MULTIPLE_CHOICE' && Array.isArray(answer.valueJson)) {
    return (answer.valueJson as string[]).join(', ');
  }
  if (questionType === 'SINGLE_CHOICE') {
    return answer.valueText || '';
  }
  if (questionType === 'RATING') {
    return answer.valueText ? `${answer.valueText} / 5` : '';
  }
  return answer.valueText || '';
}

/**
 * Grupo desplegable de respuestas de un mismo canal. Las respuestas por
 * enlace público y las de gente con cuenta se leen distinto (unas son
 * anónimas, otras identificadas), así que se muestran separadas en vez de
 * mezcladas en una sola lista.
 */
function GrupoRespuestas({
  titulo,
  descripcion,
  respuestas,
  questions,
  abiertoPorDefecto,
}: {
  titulo: string;
  descripcion: string;
  respuestas: SurveyIndividualResponse[];
  questions: SurveyIndividualResults['questions'];
  abiertoPorDefecto: boolean;
}) {
  const [abierto, setAbierto] = useState(abiertoPorDefecto);

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', marginBottom: '12px', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        style={{
          display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
          padding: '12px 14px', border: 'none', background: '#f7fafc',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        {abierto ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span style={{ fontWeight: 700, color: 'var(--azul-oscuro)', fontSize: '0.88rem' }}>{titulo}</span>
        <span className="status-badge" style={{ background: '#e2e8f0', color: '#475569', fontSize: '0.72rem' }}>
          {respuestas.length}
        </span>
        <span style={{ color: '#a0aec0', fontSize: '0.75rem', marginLeft: 'auto', textAlign: 'right' }}>
          {descripcion}
        </span>
      </button>
      {abierto && (
        <div style={{ padding: '10px 12px' }}>
          {respuestas.length === 0 ? (
            <p style={{ fontSize: '0.82rem', color: '#a0aec0', margin: '4px 0' }}>
              Todavía no hay respuestas por este medio.
            </p>
          ) : (
            respuestas.map((r) => (
              <IndividualResponseCard key={r.id} response={r} questions={questions} />
            ))
          )}
        </div>
      )}
    </div>
  );
}

// El detalle de cada persona va SIEMPRE visible: el desplegable de canal ya
// separa lo suficiente, y anidar un segundo desplegable obligaba a dos clics
// para leer una sola respuesta.
function IndividualResponseCard({ response, questions }: { response: SurveyIndividualResponse; questions: SurveyIndividualResults['questions'] }) {
  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', marginBottom: '8px', overflow: 'hidden' }}>
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
          padding: '10px 12px', background: '#fff', fontSize: '0.85rem',
        }}
      >
        <strong style={{ color: 'var(--azul-oscuro)' }}>{response.respondentName}</strong>
        {response.respondentEmail && (
          <span style={{ color: '#718096', fontSize: '0.78rem' }}>{response.respondentEmail}</span>
        )}
        <span style={{ color: '#a0aec0', fontSize: '0.75rem', marginLeft: 'auto' }}>
          {new Date(response.submittedAt).toLocaleString('es-EC', { hour12: false, timeZone: 'America/Guayaquil' })}
        </span>
      </div>
      {(
        <div style={{ padding: '12px 16px', borderTop: '1px solid #e2e8f0', background: '#f7fafc' }}>
          {questions.map((q) => {
            const answer = response.answers.find((a) => a.questionId === q.questionId);
            return (
              <div key={q.questionId} style={{ marginBottom: '10px' }}>
                <p style={{ fontSize: '0.78rem', color: '#718096', margin: '0 0 2px' }}>{q.label}</p>
                <p style={{ fontSize: '0.85rem', color: '#2d3748', margin: 0, fontWeight: 500 }}>
                  {answer ? formatAnswerValue(answer, q.type) : <em style={{ color: '#a0aec0' }}>Sin respuesta</em>}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function SurveyResultsModal({ surveyId, onClose, onChanged }: Props) {
  const [results, setResults] = useState<SurveyResults | null>(null);
  const [individualResults, setIndividualResults] = useState<SurveyIndividualResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'aggregated' | 'individual' | 'recipients'>('aggregated');

  useEffect(() => {
    setLoading(true);
    getSurveyResults(surveyId).then(setResults).finally(() => setLoading(false));
  }, [surveyId]);

  const loadIndividual = () => {
    if (individualResults) return;
    getSurveyIndividualResults(surveyId).then(setIndividualResults).catch(() => {});
  };

  const handleViewModeChange = (mode: 'aggregated' | 'individual' | 'recipients') => {
    setViewMode(mode);
    if (mode === 'individual') loadIndividual();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-lg" style={{ maxWidth: '700px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Resultados{results ? `: ${results.title}` : ''}</h3>
          <button className="modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          {loading || !results ? (
            <div className="loading-state">Cargando resultados...</div>
          ) : (
            <>
              {/* Dos canales, dos conteos: la app tiene total (los asignados) y
                  saca porcentaje; el enlace público no tiene total, así que solo
                  se cuenta lo recibido. */}
              <div style={{ fontSize: '0.85rem', color: '#718096', marginBottom: '12px', lineHeight: 1.6 }}>
                {results.totalRecipients > 0 && (
                  <div>
                    <strong>A través de la app:</strong> respondieron <strong>{results.recipientsResponded}</strong> de{' '}
                    <strong>{results.totalRecipients}</strong> ({Math.round((results.recipientsResponded / results.totalRecipients) * 100)}%).
                  </div>
                )}
                {(results.publicResponses > 0 || results.totalRecipients === 0) && (
                  <div>
                    <strong>A través del enlace:</strong> <strong>{results.publicResponses}</strong> respuesta{results.publicResponses === 1 ? '' : 's'} recibida{results.publicResponses === 1 ? '' : 's'}.
                  </div>
                )}
              </div>

              {/* Toggle de vista */}
              <div style={{ display: 'flex', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden', marginBottom: '18px' }}>
                <button
                  type="button"
                  onClick={() => handleViewModeChange('aggregated')}
                  style={{
                    flex: 1, padding: '8px 12px', border: 'none', cursor: 'pointer',
                    fontSize: '0.82rem', fontWeight: 600,
                    background: viewMode === 'aggregated' ? 'var(--azul-oscuro)' : '#fff',
                    color: viewMode === 'aggregated' ? '#fff' : '#4a5568',
                  }}
                >
                  Resumen
                </button>
                <button
                  type="button"
                  onClick={() => handleViewModeChange('individual')}
                  style={{
                    flex: 1, padding: '8px 12px', border: 'none', borderLeft: '1px solid #e2e8f0',
                    cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600,
                    background: viewMode === 'individual' ? 'var(--azul-oscuro)' : '#fff',
                    color: viewMode === 'individual' ? '#fff' : '#4a5568',
                  }}
                >
                  Por persona
                </button>
                <button
                  type="button"
                  onClick={() => handleViewModeChange('recipients')}
                  style={{
                    flex: 1, padding: '8px 12px', border: 'none', borderLeft: '1px solid #e2e8f0',
                    cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600,
                    background: viewMode === 'recipients' ? 'var(--azul-oscuro)' : '#fff',
                    color: viewMode === 'recipients' ? '#fff' : '#4a5568',
                  }}
                >
                  Destinatarios
                </button>
              </div>

              {viewMode === 'recipients' && (
                <SurveyRecipientsPanel
                  surveyId={surveyId}
                  status={results.status}
                  onChanged={() => {
                    // Los conteos de arriba y el detalle por persona quedaron viejos.
                    getSurveyResults(surveyId).then(setResults).catch(() => {});
                    setIndividualResults(null);
                    onChanged?.();
                  }}
                />
              )}

              {/* Vista agregada */}
              {viewMode === 'aggregated' && results.questions.map((q) => (
                <div key={q.questionId} style={{ marginBottom: '20px', paddingBottom: '16px', borderBottom: '1px solid #f1f5f9' }}>
                  <p style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--azul-oscuro)', margin: '0 0 8px' }}>
                    {q.label} <span style={{ fontWeight: 400, color: '#a0aec0', fontSize: '0.78rem' }}>({q.responseCount} respuesta{q.responseCount === 1 ? '' : 's'})</span>
                  </p>

                  {q.counts && (
                    <div>
                      {Object.entries(q.counts).map(([opt, count]) => {
                        const max = Math.max(1, ...Object.values(q.counts!));
                        return (
                          <div key={opt} style={{ marginBottom: '6px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '2px' }}>
                              <span>{opt}</span>
                              <span style={{ color: '#718096' }}>{count}</span>
                            </div>
                            <div style={{ background: '#f1f5f9', borderRadius: '4px', height: '8px' }}>
                              <div style={{ width: `${(count / max) * 100}%`, background: '#2b6cb0', height: '100%', borderRadius: '4px' }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.average !== undefined && (
                    <div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--azul-oscuro)', margin: '0 0 6px' }}>
                        Promedio: <strong>{q.average !== null ? q.average.toFixed(1) : '—'}</strong> / 5
                      </p>
                      {/* Una barra por valor, igual que en las preguntas de opción única; el 1 y el 5 dicen qué significan. */}
                      {[1, 2, 3, 4, 5].map((n) => {
                        const cuantas = q.distribution?.[n] || 0;
                        const maxVal = Math.max(1, ...[1, 2, 3, 4, 5].map((k) => q.distribution?.[k] || 0));
                        const nota = n === 1 ? q.etiquetas?.[0]?.trim() : n === 5 ? q.etiquetas?.[1]?.trim() : '';
                        return (
                          <div key={n} style={{ marginBottom: '6px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '2px' }}>
                              <span>{n}{nota ? <span style={{ color: '#718096' }}> · {nota}</span> : null}</span>
                              <span style={{ color: '#718096' }}>{cuantas}</span>
                            </div>
                            <div style={{ background: '#f1f5f9', borderRadius: '4px', height: '8px' }}>
                              <div style={{ width: `${(cuantas / maxVal) * 100}%`, background: '#2b6cb0', height: '100%', borderRadius: '4px' }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.textAnswers && (
                    q.textAnswers.length === 0 ? (
                      <p style={{ fontSize: '0.8rem', color: '#a0aec0' }}>Sin respuestas todavía.</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {q.textAnswers.map((a, i) => (
                          <div key={i} style={{ fontSize: '0.82rem', color: '#4a5568', background: '#f7fafc', borderRadius: '6px', padding: '6px 10px' }}>{a}</div>
                        ))}
                      </div>
                    )
                  )}
                </div>
              ))}

              {/* Vista individual */}
              {viewMode === 'individual' && (
                <>
                  {!individualResults ? (
                    <div className="loading-state">Cargando respuestas individuales...</div>
                  ) : individualResults.responses.length === 0 ? (
                    <div className="empty-state">Aún no hay respuestas registradas.</div>
                  ) : (
                    <div>
                      {/* Primero el canal, después la persona: las de enlace
                          son anónimas y las de la app están identificadas, así
                          que mezclarlas en una sola lista confundía. */}
                      <GrupoRespuestas
                        titulo="Respuestas por enlace público"
                        descripcion="Personas sin cuenta en la app"
                        respuestas={individualResults.responses.filter((r) => r.respondentId === null)}
                        questions={individualResults.questions}
                        abiertoPorDefecto={individualResults.responses.some((r) => r.respondentId === null)}
                      />
                      <GrupoRespuestas
                        titulo="Respuestas por la app"
                        descripcion="Usuarios con cuenta, identificados"
                        respuestas={individualResults.responses.filter((r) => r.respondentId !== null)}
                        questions={individualResults.questions}
                        abiertoPorDefecto={!individualResults.responses.some((r) => r.respondentId === null)}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
