import type { CheckMaterialAttributeDto, MaterialAttributeDto } from '@forethread/shared-types';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

import { readMaterialAttributes } from './material-attributes';

/** Units as the readers write them, so a typed value compares with a read one. */
const UNITS = [
  ...['mm²', 'mm', 'm', 'kg', 'g', 'A', 'mA', 'kA', 'Ah', 'V', 'kV', 'VA', 'kVA', 'W', 'kW'],
  ...['kWh', 'lm', 'K', 'Hz', 'µF', 'dB', 'Ω', '°C', '°'],
];
const UNIT_OF = new Map(UNITS.map((unit) => [unit.toLowerCase(), unit]));
UNIT_OF.set('mm2', 'mm²');
/** "10G" is a data speed, not grams. */
const unitOf = (typed: string) => (typed === 'G' ? undefined : UNIT_OF.get(typed.toLowerCase()));

/** "2.5mm2" → "2.5 mm²". Anything that is not figures and a known unit is kept as typed. */
export function tidyAttributeValue(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!value) return null;
  const match = value.match(/^(\d[\d.,/x -]*?) ?([^\d\s.,/-]+2?)$/i);
  const unit = match && unitOf(match[2]);
  if (!match || !unit) return value;
  return unit === '°' ? `${match[1]}°` : `${match[1]} ${unit}`;
}

/**
 * Attribute values the super admin checked on a Master Catalogue item
 * (FOR-429). A checked value is used instead of the one read from the item's
 * text, on the material page and in the next match run.
 */
@Injectable()
export class MaterialAttributeValuesService {
  constructor(private readonly prisma: PrismaService) {}

  async check(
    materialId: string,
    dto: CheckMaterialAttributeDto,
    user: AuthenticatedUser,
  ): Promise<MaterialAttributeDto[]> {
    assertSuperAdmin(user);
    const item = await this.load(materialId);
    if (!readMaterialAttributes(item).some((attribute) => attribute.name === dto.name)) {
      throw new BadRequestException(ERR.materials.attributeNotOfType);
    }

    const checked = {
      value: tidyAttributeValue(dto.value),
      checkedById: user.id,
      checkedAt: new Date(),
    };
    await this.prisma.materialAttributeValue.upsert({
      where: { materialId_name: { materialId, name: dto.name } },
      create: { materialId, name: dto.name, ...checked },
      update: checked,
    });
    return readMaterialAttributes(await this.load(materialId));
  }

  /** Forget a checked value. Doing it twice is not an error. */
  async uncheck(
    materialId: string,
    name: string | undefined,
    user: AuthenticatedUser,
  ): Promise<MaterialAttributeDto[]> {
    assertSuperAdmin(user);
    // Without a name the delete below would match every checked value.
    if (!name?.trim()) throw new BadRequestException(ERR.materials.attributeNameRequired);
    await this.load(materialId);
    await this.prisma.materialAttributeValue.deleteMany({ where: { materialId, name } });
    return readMaterialAttributes(await this.load(materialId));
  }

  private async load(id: string) {
    const item = await this.prisma.material.findUnique({
      where: { id },
      select: {
        name: true,
        description: true,
        subCategory: true,
        companyId: true,
        category: { select: { name: true } },
        attributeValues: { select: { name: true, value: true, checkedAt: true } },
      },
    });
    if (!item) throw new NotFoundException(ERR.materials.notFound);
    if (item.companyId !== null) throw new BadRequestException(ERR.materials.attributeMasterOnly);
    return { ...item, categoryName: item.category.name, checked: item.attributeValues };
  }
}

function assertSuperAdmin(user: AuthenticatedUser): void {
  if (user.role !== UserRole.SUPER_ADMIN) {
    throw new ForbiddenException(ERR.materials.attributeSuperAdminOnly);
  }
}
