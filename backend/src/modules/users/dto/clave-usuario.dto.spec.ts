import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateUserDto } from './create-user.dto';
import { UpdateUserDto } from './update-user.dto';
import { LoginDto } from '../../auth/dto/login.dto';

const mensajes = async (clase: new () => object, datos: object) =>
  (await validate(plainToInstance(clase, datos))).flatMap((e) => Object.values(e.constraints ?? {}));

describe('Regla única de clave (2026-12-22)', () => {
  const base = { fullName: 'Ana Pérez', email: 'ana@gemeseg.com' };

  it('crear usuario exige 8 caracteres y lo dice en español', async () => {
    expect(await mensajes(CreateUserDto, { ...base, password: '1234567' })).toEqual([
      'La contraseña debe tener al menos 8 caracteres',
    ]);
    expect(await mensajes(CreateUserDto, { ...base, password: '12345678' })).toEqual([]);
  });

  it('restablecer la clave de un usuario también exige 8', async () => {
    expect(await mensajes(UpdateUserDto, { password: 'corta' })).toEqual([
      'La contraseña debe tener al menos 8 caracteres',
    ]);
    expect(await mensajes(UpdateUserDto, {})).toEqual([]);
  });

  it('cada campo que falla trae su propio mensaje', async () => {
    const m = await mensajes(CreateUserDto, { fullName: '', email: 'no-es-correo', password: 'abc' });
    expect(m).toEqual(
      expect.arrayContaining([
        'Escribe el nombre completo',
        'Escribe un correo válido, por ejemplo nombre@empresa.com',
        'La contraseña debe tener al menos 8 caracteres',
      ]),
    );
  });

  it('el login NO exige largo mínimo (hay claves antiguas más cortas), solo que no esté vacía', async () => {
    expect(await mensajes(LoginDto, { email: 'ana@gemeseg.com', password: 'abc12' })).toEqual([]);
    expect(await mensajes(LoginDto, { email: 'ana@gemeseg.com', password: '' })).toContain('Escribe tu contraseña');
  });
});
