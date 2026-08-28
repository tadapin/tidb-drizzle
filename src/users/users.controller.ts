import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ParseBigIntPipe } from '../common/parse-bigint.pipe';
import { CreateUserDto } from './users.dto';
import { UsersService } from './users.service';

/** テナントは x-tenant-id ヘッダ（TenantMiddleware → AsyncLocalStorage）。コントローラは意識しない */
@Controller('api/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  findAll() {
    return this.users.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseBigIntPipe) id: bigint) {
    return this.users.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }
}
