import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ExportarTablaController } from './exportar-tabla.controller';

@Module({
  imports: [AuthModule],
  controllers: [ExportarTablaController],
})
export class ExportarTablaModule {}
