import { type ArgumentMetadata, BadRequestException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** Usage: @Body(new ZodPipe(schema)) body: z.infer<typeof schema> */
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown, metadata?: ArgumentMetadata): z.output<T> {
    // A POST without a body (an action button with nothing to send) is an empty object, so routes
    // whose fields are all optional accept it instead of failing with "expected object".
    const input = value === undefined && metadata?.type === 'body' ? {} : value;
    const result = this.schema.safeParse(input);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return result.data;
  }
}
