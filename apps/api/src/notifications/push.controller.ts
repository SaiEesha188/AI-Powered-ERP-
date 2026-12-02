import { type PushSubscribeInput, pushSubscribeSchema, pushUnsubscribeSchema } from '@erp/shared';
import { Body, Controller, Delete, Get, Post } from '@nestjs/common';
import type { z } from 'zod';
import { Public, RequireInstitute } from '../common/decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PushService } from './push.js';

@Controller()
export class PushController {
  constructor(private readonly push: PushService) {}

  /** Whether push is configured, and the public key the browser subscribes with. */
  @Get('push/public-key')
  @Public()
  publicKey() {
    return this.push.publicKey();
  }

  @Post('me/push-subscriptions')
  @RequireInstitute()
  subscribe(@Body(new ZodPipe(pushSubscribeSchema)) body: PushSubscribeInput) {
    return this.push.subscribe(body);
  }

  @Delete('me/push-subscriptions')
  @RequireInstitute()
  unsubscribe(@Body(new ZodPipe(pushUnsubscribeSchema)) body: z.infer<typeof pushUnsubscribeSchema>) {
    return this.push.unsubscribe(body.endpoint);
  }
}
