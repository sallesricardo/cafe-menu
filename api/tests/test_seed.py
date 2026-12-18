from app.seed import DEMO, main


async def test_seed_creates_the_demo_cafes_and_is_idempotent(client):
    await main()
    await main()  # rodar de novo não duplica nada

    for slug, (_, categories) in DEMO.items():
        r = await client.get(f"/t/{slug}/categories")
        assert r.status_code == 200
        assert [c["name"] for c in r.json()] == categories  # na ordem definida pelo seed
