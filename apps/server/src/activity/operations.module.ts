// 운영 조회와 관리자 설정 API의 HTTP 경계를 구성합니다.
import { Module } from '@nestjs/common';
import { MyDaysOffController } from '../settings/my-days-off.controller.ts';
import { OperationsController } from './operations.controller.ts';

@Module({ controllers: [OperationsController, MyDaysOffController] })
export class OperationsModule {}
