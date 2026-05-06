import { prisma } from "@/lib/prisma";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const memberId = Number(id);
  if (Number.isNaN(memberId)) {
    return Response.json({ error: "IDが不正です。" }, { status: 400 });
  }

  await prisma.teamMember.delete({
    where: { id: memberId },
  });

  return Response.json({ ok: true });
}
