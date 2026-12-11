import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../../../config/app.config.js';
import type { EmailTemplate } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma.service.js';
import {
  CreateEmailTemplateDto,
  UpdateEmailTemplateDto,
} from '../dto/email-template.dto.js';

export interface RenderedEmailTemplate {
  subject: string;
  bodyHtml: string;
  recipientEmails: string[];
  ccEmails: string[];
  bccEmails: string[];
}

@Injectable()
export class EmailTemplateService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  async findAll(): Promise<EmailTemplate[]> {
    return this.prisma.emailTemplate.findMany({
      orderBy: { eventKey: 'asc' },
    });
  }

  async findById(id: string): Promise<EmailTemplate> {
    const template = await this.prisma.emailTemplate.findUnique({
      where: { id },
    });
    if (!template) {
      throw new NotFoundException(`Email template "${id}" not found`);
    }
    return template;
  }

  async findByEventKey(eventKey: string): Promise<EmailTemplate | null> {
    return this.prisma.emailTemplate.findUnique({
      where: { eventKey: eventKey.trim().toUpperCase() },
    });
  }

  async create(dto: CreateEmailTemplateDto): Promise<EmailTemplate> {
    const eventKey = dto.eventKey.trim().toUpperCase();
    const existing = await this.prisma.emailTemplate.findUnique({
      where: { eventKey },
    });

    if (existing) {
      throw new ConflictException(
        `Email template with eventKey "${eventKey}" already exists`,
      );
    }

    return this.prisma.emailTemplate.create({
      data: {
        eventKey,
        name: dto.name.trim(),
        subject: dto.subject,
        bodyHtml: dto.bodyHtml,
        variables: this.normalizeList(dto.variables),
        isActive: dto.isActive ?? true,
        recipientEmails: this.normalizeEmailList(dto.recipientEmails),
        ccEmails: this.normalizeEmailList(dto.ccEmails),
        bccEmails: this.normalizeEmailList(dto.bccEmails),
      },
    });
  }

  async update(
    id: string,
    dto: UpdateEmailTemplateDto,
  ): Promise<EmailTemplate> {
    await this.findById(id);

    return this.prisma.emailTemplate.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.subject !== undefined ? { subject: dto.subject } : {}),
        ...(dto.bodyHtml !== undefined ? { bodyHtml: dto.bodyHtml } : {}),
        ...(dto.variables !== undefined
          ? { variables: this.normalizeList(dto.variables) }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.recipientEmails !== undefined
          ? { recipientEmails: this.normalizeEmailList(dto.recipientEmails) }
          : {}),
        ...(dto.ccEmails !== undefined
          ? { ccEmails: this.normalizeEmailList(dto.ccEmails) }
          : {}),
        ...(dto.bccEmails !== undefined
          ? { bccEmails: this.normalizeEmailList(dto.bccEmails) }
          : {}),
      },
    });
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    await this.findById(id);
    await this.prisma.emailTemplate.delete({ where: { id } });
    return { deleted: true, id };
  }

  renderTemplate(
    template: EmailTemplate,
    variables: Record<string, string | number | boolean> = {},
  ): RenderedEmailTemplate {
    const mergedVars: Record<string, string> = {
      appName: this.config.appName,
      frontendUrl: this.config.frontendUrl,
    };

    for (const [key, value] of Object.entries(variables)) {
      if (value !== undefined && value !== null) {
        mergedVars[key] = String(value);
      }
    }

    const subject = this.interpolate(template.subject, mergedVars, false);
    const bodyHtml = this.interpolate(template.bodyHtml, mergedVars, true);

    return {
      subject,
      bodyHtml,
      recipientEmails: this.normalizeEmailList(template.recipientEmails),
      ccEmails: this.normalizeEmailList(template.ccEmails),
      bccEmails: this.normalizeEmailList(template.bccEmails),
    };
  }

  private interpolate(
    input: string,
    vars: Record<string, string>,
    escapeValues: boolean,
  ): string {
    return input.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key: string) => {
      if (!(key in vars)) {
        return match;
      }
      const value = vars[key];
      return escapeValues ? this.escapeHtml(value) : value;
    });
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private normalizeList(items?: string[]): string[] {
    if (!items) return [];
    return Array.from(
      new Set(items.map((item) => item.trim()).filter(Boolean)),
    );
  }

  private normalizeEmailList(items?: string[]): string[] {
    if (!items) return [];
    return Array.from(
      new Set(items.map((item) => item.trim().toLowerCase()).filter(Boolean)),
    );
  }
}
