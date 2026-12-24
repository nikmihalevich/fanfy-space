import {
  createHealthOpenApiDocument,
  healthPath,
  healthResponseSchema,
  readinessPath,
  readinessResponseSchema,
} from '@fanfy/api-contracts/health';
import { InfrastructureService } from '@fanfy/backend/infrastructure';
import {
  Controller,
  Get,
  Header,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { readApplicationVersion } from '../application-version.js';
import { createSessionOpenApiPaths } from '@fanfy/api-contracts/session';
import { readDevLoginConfiguration } from '@fanfy/backend/dev-login';
import { authoringOpenApiPaths } from '@fanfy/api-contracts/authoring';
import { readingOpenApiPaths } from '@fanfy/api-contracts/reading';
import { adminOpenApiPaths } from '@fanfy/api-contracts/admin';
import { simulationEnabled } from '@fanfy/backend/sales';

@Controller()
export class HealthController {
  private readonly devLoginEnabled = Boolean(readDevLoginConfiguration());
  private readonly openApi = createHealthOpenApiDocument(
    readApplicationVersion(),
  );

  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
  ) {}

  @Get(healthPath)
  @Header('Cache-Control', 'no-store')
  health() {
    return healthResponseSchema.parse({ status: 'ok' });
  }

  @Get('/openapi.json')
  @Header('Cache-Control', 'no-store')
  document() {
    return {
      ...this.openApi,
      components: {
        securitySchemes: {
          sessionCookie: { type: 'apiKey', in: 'cookie', name: 'fnf_session' },
        },
      },
      paths: {
        ...this.openApi.paths,
        ...createSessionOpenApiPaths(
          this.devLoginEnabled,
          process.env.FNF_GOOGLE_OAUTH_ENABLED === '1',
        ),
        ...authoringOpenApiPaths(),
        ...readingOpenApiPaths(),
        ...adminOpenApiPaths(simulationEnabled()),
      },
    };
  }

  @Get(readinessPath)
  @Header('Cache-Control', 'no-store')
  async ready() {
    if (!(await this.infrastructure.isReady())) {
      throw new ServiceUnavailableException(
        readinessResponseSchema.parse({ status: 'unavailable' }),
      );
    }
    return readinessResponseSchema.parse({ status: 'ready' });
  }
}
