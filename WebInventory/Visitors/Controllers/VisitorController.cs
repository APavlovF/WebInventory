using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WebInventory.Data;
using WebInventory.Visitors.Models;

namespace WebInventory.Visitors.Controllers;

[ApiController]
[Route("api/visitor")]
public class VisitorController(EfDbContext context) : ControllerBase
{
    // Contract: every date going in or out of this API is UTC. The browser converts to/from local time.
    // Npgsql only accepts DateTimeKind.Utc for timestamptz, and EF turns `default` into a Kind=Unspecified
    // parameter, so we compare against a Utc-kind "no date" value instead.
    private static readonly DateTime NoDate = DateTime.SpecifyKind(default, DateTimeKind.Utc);

    private static DateTime AsUtc(DateTime d) => d.Kind switch
    {
        DateTimeKind.Utc => d,
        DateTimeKind.Local => d.ToUniversalTime(),   // model binding of "...Z" query values lands here
        _ => DateTime.SpecifyKind(d, DateTimeKind.Utc) // no zone given: by contract it is UTC
    };

    [HttpPost("in")]
    public async Task<IActionResult> Upsert([FromBody] List<Visitor> visitors)
    {
        if (visitors.Count == 0)
        {
            return BadRequest("No visitors provided.");
        }

        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

        HashSet<int> ids = [.. visitors.Where(v => v.Id != 0).Select(v => v.Id)];
        Dictionary<int, Visitor> existing = await context.Visitors
            .Where(v => v.UserId == userId && ids.Contains(v.Id))
            .ToDictionaryAsync(v => v.Id);

        List<Visitor> result = []; // same order as the request: the client matches ids by position
        foreach (Visitor incoming in visitors)
        {
            incoming.DateIn = AsUtc(incoming.DateIn);
            incoming.DateOut = AsUtc(incoming.DateOut);
            string note = incoming.TrimLength(incoming.Note);

            if (existing.TryGetValue(incoming.Id, out Visitor db))
            {
                // Known record that belongs to this user: update every field (last write wins).
                db.Badge = incoming.TrimLength(incoming.Badge);
                db.Name = incoming.TrimLength(incoming.Name);
                db.Role = incoming.TrimLength(incoming.Role);
                db.Destination = incoming.TrimLength(incoming.Destination);
                db.Note = note;
                db.DateIn = incoming.DateIn;
                db.DateOut = incoming.DateOut; // NoDate here means "back on site", so reopening works too
                result.Add(db);
            }
            else
            {
                // New record
                incoming.UserId = userId;
                incoming.Name = incoming.TrimLength(incoming.Name); 
                incoming.Note = note;
                context.Visitors.Add(incoming);
                result.Add(incoming);
            }
        }

        await context.SaveChangesAsync();
        
        return Ok(result);
    }

    [HttpPost("get")]
    public async Task<IActionResult> Get(DateTime? from, DateTime? to)
    {
        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        DateTime start = from.HasValue ? AsUtc(from.Value) : NoDate;
        DateTime end = to.HasValue ? AsUtc(to.Value) : DateTime.SpecifyKind(DateTime.MaxValue, DateTimeKind.Utc);

        // Filter by arrival time: "records that arrived between from and to"
        List<Visitor> visitors = await context.Visitors.Where(v => v.UserId == userId)
            .Where(v => v.DateIn >= start && v.DateIn <= end).ToListAsync();

        return Ok(visitors);
    }
}