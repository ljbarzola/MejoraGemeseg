import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SurveyService, opcionesAGuardar } from './survey.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { GmailMailService } from '../../mail/gmail-mail.service';

// Encuestas con dos canales: destinatarios con cuenta en la app y enlace
// público para gente sin cuenta. Lo que se prueba acá es sobre todo el
// segundo, que es el que no tiene sesión detrás y por lo tanto no puede
// apoyarse en ningún guard.
describe('SurveyService', () => {
  let service: SurveyService;
  let prisma: {
    user: { findMany: jest.Mock };
    survey: { create: jest.Mock; findFirst: jest.Mock; update: jest.Mock };
    surveyResponse: { create: jest.Mock };
    notificationConfig: { findUnique: jest.Mock };
    surveyQuestion: { deleteMany: jest.Mock; update: jest.Mock; create: jest.Mock };
    $transaction: jest.Mock;
  };
  let notificationsService: { create: jest.Mock };
  let gmailMailService: { sendMail: jest.Mock };

  const preguntas = [
    { label: '¿Qué tal la atención?', type: 'SHORT_TEXT' as const, required: true },
  ];

  beforeEach(() => {
    prisma = {
      user: { findMany: jest.fn().mockResolvedValue([]) },
      survey: {
        create: jest.fn().mockResolvedValue({ id: 1, title: 'Encuesta' }),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: 1 }),
      },
      surveyResponse: { create: jest.fn().mockResolvedValue({ id: 10 }) },
      notificationConfig: { findUnique: jest.fn().mockResolvedValue(null) },
      surveyQuestion: {
        deleteMany: jest.fn().mockReturnValue('delete'),
        update: jest.fn().mockReturnValue('update'),
        create: jest.fn().mockReturnValue('create'),
      },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    notificationsService = { create: jest.fn().mockResolvedValue(undefined) };
    gmailMailService = { sendMail: jest.fn().mockResolvedValue(undefined) };
    service = new SurveyService(
      prisma as unknown as PrismaService,
      notificationsService as unknown as NotificationsService,
      gmailMailService as unknown as GmailMailService,
    );
  });

  describe('create', () => {
    it('rechaza una encuesta sin destinatarios y sin enlace público: no le llegaría a nadie', async () => {
      await expect(
        service.create(
          { title: 'Clima laboral', questions: preguntas, recipientUserIds: [] },
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.survey.create).not.toHaveBeenCalled();
    });

    it('permite una encuesta SOLO de enlace público, sin destinatarios de la app', async () => {
      await service.create(
        {
          title: 'Satisfacción de proveedores',
          questions: preguntas,
          recipientUserIds: [],
          publicEnabled: true,
        },
        1,
        1,
      );

      const data = prisma.survey.create.mock.calls[0][0].data;
      expect(data.publicEnabled).toBe(true);
      expect(data.publicToken).toEqual(expect.any(String));
      // Token largo: el enlace es la única credencial, no puede ser adivinable.
      expect(data.publicToken.length).toBeGreaterThanOrEqual(32);
      expect(data.recipients.create).toEqual([]);
    });

    it('no genera token cuando el enlace público no se pidió', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 5 }]);

      await service.create(
        { title: 'Interna', questions: preguntas, recipientUserIds: [5] },
        1,
        1,
      );

      const data = prisma.survey.create.mock.calls[0][0].data;
      expect(data.publicEnabled).toBe(false);
      expect(data.publicToken).toBeNull();
    });

    it('avisa cuando los destinatarios elegidos no son de la empresa, en vez de crearla vacía', async () => {
      prisma.user.findMany.mockResolvedValue([]);

      await expect(
        service.create(
          { title: 'Interna', questions: preguntas, recipientUserIds: [99] },
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('notificaciones a destinatarios internos (correo + in-app)', () => {
    it('al crear una encuesta PUBLICADA con destinatarios, notifica in-app y por correo a cada uno', async () => {
      prisma.user.findMany.mockResolvedValue([
        { id: 5, email: 'a@empresa.com' },
        { id: 6, email: 'b@empresa.com' },
      ]);
      prisma.survey.create.mockResolvedValue({ id: 1, title: 'Clima laboral' });

      await service.create(
        { title: 'Clima laboral', questions: preguntas, recipientUserIds: [5, 6] },
        1,
        1,
      );

      expect(notificationsService.create).toHaveBeenCalledTimes(2);
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 5, companyId: 1, link: '/rrhh/encuestas' }),
      );
      expect(gmailMailService.sendMail).toHaveBeenCalledTimes(2);
      expect(gmailMailService.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'a@empresa.com' }),
      );
    });

    it('al crear un BORRADOR no notifica a nadie todavía', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 5, email: 'a@empresa.com' }]);

      await service.create(
        {
          title: 'Clima laboral',
          questions: preguntas,
          recipientUserIds: [5],
          guardarComoBorrador: true,
        },
        1,
        1,
      );

      expect(notificationsService.create).not.toHaveBeenCalled();
      expect(gmailMailService.sendMail).not.toHaveBeenCalled();
    });

    it('una encuesta SOLO de enlace público (sin destinatarios internos) no genera notificaciones', async () => {
      await service.create(
        { title: 'Proveedores', questions: preguntas, recipientUserIds: [], publicEnabled: true },
        1,
        1,
      );

      expect(notificationsService.create).not.toHaveBeenCalled();
      expect(gmailMailService.sendMail).not.toHaveBeenCalled();
    });

    it('al publicar un borrador, notifica a los destinatarios ya guardados', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        id: 3,
        title: 'Encuesta de salida',
        status: 'DRAFT',
        publicEnabled: false,
        recipients: [{ userId: 8 }],
      });
      prisma.user.findMany.mockResolvedValue([{ id: 8, email: 'c@empresa.com' }]);

      await service.publish(3, 1);

      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 8, companyId: 1 }),
      );
      expect(gmailMailService.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'c@empresa.com' }),
      );
    });

    it('un destinatario sin email registrado recibe la notificación in-app pero no se intenta enviar correo', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 5, email: null }]);

      await service.create(
        { title: 'Clima laboral', questions: preguntas, recipientUserIds: [5] },
        1,
        1,
      );

      expect(notificationsService.create).toHaveBeenCalledTimes(1);
      expect(gmailMailService.sendMail).not.toHaveBeenCalled();
    });

    it('si falla el correo de un destinatario, igual se le crea la notificación in-app y se sigue con el resto', async () => {
      prisma.user.findMany.mockResolvedValue([
        { id: 5, email: 'a@empresa.com' },
        { id: 6, email: 'b@empresa.com' },
      ]);
      gmailMailService.sendMail
        .mockRejectedValueOnce(new Error('SMTP caído'))
        .mockResolvedValueOnce(undefined);

      await service.create(
        { title: 'Clima laboral', questions: preguntas, recipientUserIds: [5, 6] },
        1,
        1,
      );

      expect(notificationsService.create).toHaveBeenCalledTimes(2);
      expect(gmailMailService.sendMail).toHaveBeenCalledTimes(2);
    });

    it('si falla la notificación in-app de un destinatario, igual se le intenta enviar el correo', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 5, email: 'a@empresa.com' }]);
      notificationsService.create.mockRejectedValueOnce(new Error('DB caída'));

      await service.create(
        { title: 'Clima laboral', questions: preguntas, recipientUserIds: [5] },
        1,
        1,
      );

      expect(gmailMailService.sendMail).toHaveBeenCalledTimes(1);
    });
  });

  describe('getPublicSurvey', () => {
    it('devuelve solo lo necesario para pintar el formulario', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        id: 3,
        title: 'Satisfacción',
        description: 'Cuéntanos',
        status: 'PUBLISHED',
        questions: [
          { id: 7, label: '¿Cómo te atendimos?', type: 'SINGLE_CHOICE', options: ['Bien', 'Mal'], required: true },
        ],
      });

      const result = await service.getPublicSurvey('tok');

      expect(result).toEqual({
        title: 'Satisfacción',
        description: 'Cuéntanos',
        cerrada: false,
        questions: [
          { id: 7, label: '¿Cómo te atendimos?', type: 'SINGLE_CHOICE', options: ['Bien', 'Mal'], required: true },
        ],
      });
      // Nada de la empresa ni de otras respuestas puede salir por acá.
      expect(Object.keys(result)).not.toContain('companyId');
      expect(Object.keys(result)).not.toContain('recipients');
    });

    it('busca por token Y publicEnabled: una encuesta sin enlace activo no se puede leer', async () => {
      prisma.survey.findFirst.mockResolvedValue(null);

      await expect(service.getPublicSurvey('tok')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.survey.findFirst.mock.calls[0][0].where).toEqual(
        expect.objectContaining({ publicToken: 'tok', publicEnabled: true }),
      );
    });

    it('marca como cerrada la encuesta que ya no acepta respuestas, sin romper el enlace', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        id: 3, title: 'X', description: null, status: 'CLOSED', questions: [],
      });

      await expect(service.getPublicSurvey('tok')).resolves.toEqual(
        expect.objectContaining({ cerrada: true }),
      );
    });
  });

  describe('submitPublicResponse', () => {
    const surveyAbierta = {
      id: 3,
      status: 'PUBLISHED',
      questions: [
        { id: 7, label: 'Nombre', required: true },
        { id: 8, label: 'Comentario', required: false },
      ],
    };

    it('guarda la respuesta sin respondentId (nadie inició sesión)', async () => {
      prisma.survey.findFirst.mockResolvedValue(surveyAbierta);

      await service.submitPublicResponse('tok', {
        answers: [{ questionId: 7, valueText: 'Ana' }],
      });

      const data = prisma.surveyResponse.create.mock.calls[0][0].data;
      expect(data.surveyId).toBe(3);
      expect(data.respondentId).toBeNull();
      expect(data.answers.create).toEqual([
        { questionId: 7, valueText: 'Ana', valueJson: undefined },
      ]);
    });

    it('exige las preguntas obligatorias igual que el envío con sesión', async () => {
      prisma.survey.findFirst.mockResolvedValue(surveyAbierta);

      await expect(
        service.submitPublicResponse('tok', {
          answers: [{ questionId: 8, valueText: 'solo el opcional' }],
        }),
      ).rejects.toThrow(/Nombre/);
      expect(prisma.surveyResponse.create).not.toHaveBeenCalled();
    });

    it('descarta respuestas a preguntas que no son de esta encuesta', async () => {
      prisma.survey.findFirst.mockResolvedValue(surveyAbierta);

      await service.submitPublicResponse('tok', {
        answers: [
          { questionId: 7, valueText: 'Ana' },
          { questionId: 999, valueText: 'colada de otra encuesta' },
        ],
      });

      const data = prisma.surveyResponse.create.mock.calls[0][0].data;
      expect(data.answers.create).toHaveLength(1);
      expect(data.answers.create[0].questionId).toBe(7);
    });

    it('rechaza responder una encuesta ya cerrada', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        ...surveyAbierta,
        status: 'CLOSED',
      });

      await expect(
        service.submitPublicResponse('tok', {
          answers: [{ questionId: 7, valueText: 'Ana' }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.surveyResponse.create).not.toHaveBeenCalled();
    });

    it('rechaza un token inexistente', async () => {
      prisma.survey.findFirst.mockResolvedValue(null);

      await expect(
        service.submitPublicResponse('inventado', { answers: [] }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // Regresión encontrada probando el flujo real en local: una respuesta de
  // opción única enviada como valueJson se guardaba pero NO aparecía en los
  // conteos. Con el enlace público abierto a cualquiera, una respuesta que se
  // pierde en silencio es el peor resultado posible.
  describe('getResults con opciones', () => {
    function conRespuestas(answers: any[]) {
      prisma.survey.findFirst.mockResolvedValue({
        id: 3,
        title: 'X',
        status: 'PUBLISHED',
        questions: [
          { id: 7, label: 'Calificación', type: 'SINGLE_CHOICE', options: ['Bien', 'Mal'] },
        ],
        recipients: [],
        responses: answers.map((a) => ({ answers: [{ questionId: 7, ...a }] })),
      });
    }

    it('cuenta la opción única llegue como valueText o como valueJson', async () => {
      conRespuestas([
        { valueText: 'Bien', valueJson: null },
        { valueText: null, valueJson: 'Bien' },
        { valueText: null, valueJson: 'Mal' },
      ]);

      const res = await service.getResults(3, 1);

      expect(res.questions[0].counts).toEqual({ Bien: 2, Mal: 1 });
    });

    it('ignora respuestas vacías en vez de contarlas como una opción', async () => {
      conRespuestas([
        { valueText: '  ', valueJson: null },
        { valueText: null, valueJson: null },
        { valueText: 'Bien', valueJson: null },
      ]);

      const res = await service.getResults(3, 1);

      expect(res.questions[0].counts).toEqual({ Bien: 1, Mal: 0 });
    });
  });

  describe('setPublicLink', () => {
    it('reutiliza el token anterior al reactivar, para no invalidar un enlace ya repartido', async () => {
      prisma.survey.findFirst.mockResolvedValue({ id: 3, publicToken: 'token-viejo' });

      await service.setPublicLink(3, 1, true);

      expect(prisma.survey.update).toHaveBeenCalledWith({
        where: { id: 3 },
        data: { publicEnabled: true, publicToken: 'token-viejo' },
      });
    });

    it('genera token la primera vez que se activa', async () => {
      prisma.survey.findFirst.mockResolvedValue({ id: 3, publicToken: null });

      await service.setPublicLink(3, 1, true);

      const data = prisma.survey.update.mock.calls[0][0].data;
      expect(data.publicToken).toEqual(expect.any(String));
      expect(data.publicToken.length).toBeGreaterThanOrEqual(32);
    });

    it('al desactivar deja el token intacto, solo apaga el acceso', async () => {
      prisma.survey.findFirst.mockResolvedValue({ id: 3, publicToken: 'token-viejo' });

      await service.setPublicLink(3, 1, false);

      expect(prisma.survey.update).toHaveBeenCalledWith({
        where: { id: 3 },
        data: { publicEnabled: false },
      });
    });

    it('no toca encuestas de otra empresa', async () => {
      prisma.survey.findFirst.mockResolvedValue(null);

      await expect(service.setPublicLink(3, 1, true)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.survey.update).not.toHaveBeenCalled();
    });
  });

  describe('reopen', () => {
    it('vuelve a publicar una encuesta cerrada sin tocar las respuestas', async () => {
      prisma.survey.findFirst.mockResolvedValue({ id: 3, status: 'CLOSED' });

      await service.reopen(3, 1);

      expect(prisma.survey.update).toHaveBeenCalledWith({
        where: { id: 3 },
        data: { status: 'PUBLISHED' },
      });
      expect(prisma.surveyResponse.create).not.toHaveBeenCalled();
    });

    it('no reabre una encuesta que sigue activa', async () => {
      prisma.survey.findFirst.mockResolvedValue({ id: 3, status: 'PUBLISHED' });

      await expect(service.reopen(3, 1)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.survey.update).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    const encuesta = (estado: string, respuestasQ1 = 0) => ({
      id: 7,
      status: estado,
      questions: [
        { id: 1, label: 'Q1', type: 'SHORT_TEXT', _count: { answers: respuestasQ1 } },
        { id: 2, label: 'Q2', type: 'RATING', _count: { answers: 3 } },
      ],
    });

    it('actualiza las existentes, crea las nuevas y elimina las que ya no llegan, en cualquier estado', async () => {
      prisma.survey.findFirst.mockResolvedValue(encuesta('PUBLISHED'));

      await service.update(
        7,
        {
          title: '  Clima  ',
          questions: [
            { id: 1, label: ' Q1 editada ', type: 'LONG_TEXT' },
            { label: 'Nueva', type: 'SHORT_TEXT' },
          ],
        },
        1,
      );

      expect(prisma.surveyQuestion.deleteMany).toHaveBeenCalledWith({
        where: { surveyId: 7, id: { in: [2] } },
      });
      expect(prisma.surveyQuestion.update.mock.calls[0][0].where).toEqual({ id: 1 });
      expect(prisma.surveyQuestion.update.mock.calls[0][0].data.label).toBe('Q1 editada');
      expect(prisma.surveyQuestion.create.mock.calls[0][0].data).toMatchObject({
        surveyId: 7,
        label: 'Nueva',
        order: 1,
        required: true,
      });
      expect(prisma.survey.update.mock.calls[0][0].data.title).toBe('Clima');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('no deja cambiar el tipo de una pregunta que ya tiene respuestas', async () => {
      prisma.survey.findFirst.mockResolvedValue(encuesta('PUBLISHED'));

      await expect(
        service.update(7, { title: 'X', questions: [{ id: 2, label: 'Q2', type: 'SHORT_TEXT' }] }, 1),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('sí deja pasar de texto corto a texto largo aunque tenga respuestas', async () => {
      prisma.survey.findFirst.mockResolvedValue(encuesta('PUBLISHED', 5));

      await service.update(7, { title: 'X', questions: [{ id: 1, label: 'Q1', type: 'LONG_TEXT' }] }, 1);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('exige al menos 2 opciones en las preguntas de opción', async () => {
      prisma.survey.findFirst.mockResolvedValue(encuesta('DRAFT'));

      await expect(
        service.update(
          7,
          { title: 'X', questions: [{ label: 'Elige', type: 'SINGLE_CHOICE', options: ['Solo una'] }] },
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza una pregunta que no pertenece a la encuesta', async () => {
      prisma.survey.findFirst.mockResolvedValue(encuesta('DRAFT'));

      await expect(
        service.update(7, { title: 'X', questions: [{ id: 99, label: 'Ajena', type: 'SHORT_TEXT' }] }, 1),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('no encuentra una encuesta de otra empresa', async () => {
      prisma.survey.findFirst.mockResolvedValue(null);

      await expect(
        service.update(7, { title: 'X', questions: [{ label: 'Q', type: 'SHORT_TEXT' }] }, 1),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // Escala 1 a 5: «options» guarda lo que significan el 1 y el 5 (2026-12-22).
  describe('opcionesAGuardar', () => {
    it('opción única y múltiple: la lista sin vacíos', () => {
      expect(opcionesAGuardar('SINGLE_CHOICE', [' Sí ', '', 'No'])).toEqual(['Sí', 'No']);
      expect(opcionesAGuardar('MULTIPLE_CHOICE', ['A', 'B'])).toEqual(['A', 'B']);
    });

    it('escala: guarda los dos extremos, aunque uno quede vacío', () => {
      expect(opcionesAGuardar('RATING', ['Muy malo', 'Muy bueno'])).toEqual(['Muy malo', 'Muy bueno']);
      expect(opcionesAGuardar('RATING', ['', 'Excelente'])).toEqual(['', 'Excelente']);
    });

    it('escala sin textos o texto libre: no guarda nada', () => {
      expect(opcionesAGuardar('RATING', ['', ' '])).toBeNull();
      expect(opcionesAGuardar('RATING', undefined)).toBeNull();
      expect(opcionesAGuardar('SHORT_TEXT', ['basura'])).toBeNull();
    });

    it('recorta los textos de la escala a 60 caracteres', () => {
      const largo = 'x'.repeat(100);
      expect(opcionesAGuardar('RATING', [largo, 'ok'])?.[0]).toHaveLength(60);
    });

    it('al editar, la pregunta de escala conserva sus extremos', async () => {
      prisma.survey.findFirst.mockResolvedValue({
        id: 7, status: 'DRAFT', questions: [{ id: 3, label: 'Atención', type: 'RATING', _count: { answers: 0 } }],
      });
      await service.update(7, { title: 'X', questions: [{ id: 3, label: 'Atención', type: 'RATING', options: ['Pésima', 'Excelente'] }] }, 1);
      expect(prisma.surveyQuestion.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ options: ['Pésima', 'Excelente'] }) }),
      );
    });
  });
});
