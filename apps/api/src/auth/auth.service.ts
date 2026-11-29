import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import ms, { type StringValue } from 'ms';
import type { Env } from '../config/index';
import { PrismaService } from '../prisma/index';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { JwtPayload } from './strategies/jwt.strategy';

export interface GoogleProfile {
  googleId: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
}

/** Returned by all auth endpoints — refresh token is sent via httpOnly cookie */
export interface AuthResult {
  accessToken: string;
  /** Raw refresh token — controller sets this as httpOnly cookie, never sent to client in body */
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResult> {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { username: dto.username }] },
    });

    if (existing) {
      throw new ConflictException('Email or username already taken');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        username: dto.username,
        displayName: dto.displayName,
        passwordHash,
      },
    });

    return this.issueTokens(user);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });

    if (!user?.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);

    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.issueTokens(user);
  }

  async refresh(rawRefreshToken: string): Promise<AuthResult> {
    const [selector, verifier] = this.splitToken(rawRefreshToken);

    const token = await this.prisma.refreshToken.findUnique({
      where: { selector },
      include: { user: true },
    });

    if (!token || token.revoked || token.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const valid = await bcrypt.compare(verifier, token.tokenHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    await this.prisma.refreshToken.update({
      where: { id: token.id },
      data: { revoked: true },
    });

    return this.issueTokens(token.user);
  }

  async logout(userId: string, rawRefreshToken: string): Promise<void> {
    const [selector, verifier] = this.splitToken(rawRefreshToken);

    const token = await this.prisma.refreshToken.findUnique({
      where: { selector },
    });

    if (!token || token.userId !== userId || token.revoked) return;

    const valid = await bcrypt.compare(verifier, token.tokenHash);
    if (!valid) return;

    await this.prisma.refreshToken.update({
      where: { id: token.id },
      data: { revoked: true },
    });
  }

  async findOrCreateGoogleUser(profile: GoogleProfile): Promise<User> {
    const byGoogleId = await this.prisma.user.findUnique({
      where: { googleId: profile.googleId },
    });
    if (byGoogleId) return byGoogleId;

    const byEmail = await this.prisma.user.findUnique({
      where: { email: profile.email },
    });
    if (byEmail) {
      return this.prisma.user.update({
        where: { id: byEmail.id },
        data: { googleId: profile.googleId, avatarUrl: profile.avatarUrl },
      });
    }

    const baseUsername = profile.email
      .split('@')[0]
      .replace(/[^a-z0-9_]/gi, '_')
      .slice(0, 20);

    let finalUsername = baseUsername;
    let suffix = 1;
    while (await this.prisma.user.findUnique({ where: { username: finalUsername } })) {
      finalUsername = `${baseUsername}${String(suffix++)}`;
    }

    return this.prisma.user.create({
      data: {
        email: profile.email,
        username: finalUsername,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        googleId: profile.googleId,
      },
    });
  }

  async issueTokens(user: User): Promise<AuthResult> {
    const accessToken = this.signAccessToken(user);

    const selector = randomBytes(16).toString('hex'); // 32 chars — public lookup key
    const verifier = randomBytes(32).toString('hex'); // 64 chars — secret, stored as hash
    const tokenHash = await bcrypt.hash(verifier, 10);

    const expiresInStr = this.config.get('JWT_REFRESH_EXPIRES_IN', { infer: true });
    const expiresAt = new Date(Date.now() + ms(expiresInStr as StringValue));

    await this.prisma.refreshToken.create({
      data: { userId: user.id, selector, tokenHash, expiresAt },
    });

    return { accessToken, refreshToken: `${selector}.${verifier}` };
  }

  /** Split "selector.verifier" token into its two parts */
  private splitToken(raw: string): [string, string] {
    const dot = raw.indexOf('.');
    if (dot === -1) throw new UnauthorizedException('Invalid refresh token format');
    return [raw.slice(0, dot), raw.slice(dot + 1)];
  }

  private signAccessToken(user: User): string {
    const payload: JwtPayload = { sub: user.id, email: user.email };

    return this.jwtService.sign(payload, {
      secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
      expiresIn: this.config.get('JWT_ACCESS_EXPIRES_IN', { infer: true }),
    });
  }
}
