import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ParseBigIntPipe } from '../common/parse-bigint.pipe';
import { CreateCommentDto, CreatePostDto, ListPostsQuery } from './posts.dto';
import { PostsService } from './posts.service';

@Controller('api/posts')
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  @Get()
  findAll(@Query() query: ListPostsQuery) {
    return this.posts.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseBigIntPipe) id: bigint) {
    return this.posts.findOne(id);
  }

  @Post()
  create(@Body() dto: CreatePostDto) {
    return this.posts.create(dto);
  }

  @Post(':id/comments')
  addComment(@Param('id', ParseBigIntPipe) id: bigint, @Body() dto: CreateCommentDto) {
    return this.posts.addComment(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseBigIntPipe) id: bigint) {
    return this.posts.remove(id);
  }
}
