import { ComplaintService } from './complaint.service';

// Aviso en la app al autor de la queja cuando RRHH responde (2026-12-22). Una queja anónima no guarda quién la envió,
// así que no se le avisa a nadie: el anonimato no se rompe.
describe('ComplaintService.responder: aviso al autor', () => {
  const armar = (queja: object) => {
    const prisma = {
      complaint: { findFirst: jest.fn().mockResolvedValue(queja) },
      complaintStageChange: { create: jest.fn().mockResolvedValue({}) },
    };
    const notificaciones = { create: jest.fn().mockResolvedValue({}) };
    const servicio = new ComplaintService(prisma as never, notificaciones as never);
    return { servicio, notificaciones };
  };
  const base = { id: 7, companyId: 1, status: 'RECIBIDA', description: 'x' };

  it('avisa en la app a quien envió una queja con nombre', async () => {
    const { servicio, notificaciones } = armar({ ...base, isAnonymous: false, submittedBy: 25 });
    await servicio.responder(7, 'Gracias, lo revisamos', 1, 99);
    expect(notificaciones.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 25, companyId: 1, link: '/rrhh/quejas', message: 'Gracias, lo revisamos' }),
    );
  });

  it('no avisa a nadie si la queja es anónima', async () => {
    const { servicio, notificaciones } = armar({ ...base, isAnonymous: true, submittedBy: null });
    await servicio.responder(7, 'Gracias, lo revisamos', 1, 99);
    expect(notificaciones.create).not.toHaveBeenCalled();
  });

  it('si el aviso falla, la respuesta igual queda guardada', async () => {
    const { servicio, notificaciones } = armar({ ...base, isAnonymous: false, submittedBy: 25 });
    notificaciones.create.mockRejectedValue(new Error('caída'));
    await expect(servicio.responder(7, 'Gracias, lo revisamos', 1, 99)).resolves.not.toThrow();
  });
});
