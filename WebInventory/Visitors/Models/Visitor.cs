using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WebInventory.Models;

namespace WebInventory.Visitors.Models;

public class Visitor : IEntityTypeConfiguration<Visitor>
{
    public string Badge { get; set; }
    public DateTime DateIn { get; set; }
    public DateTime DateOut { get; set; }
    public string Destination { get; set; }
    public int Id { get; set; }
    public string Name { get; set; }
    public string Note { get; set; }
    public string Role { get; set; }
    public User User { get; set; }
    public int UserId { get; set; }

    public void Configure(EntityTypeBuilder<Visitor> builder)
    {
        builder.Property(v => v.Badge).HasMaxLength(250);
        builder.Property(v => v.Destination).HasMaxLength(250);
        builder.Property(v => v.Name).HasMaxLength(250);
        builder.Property(v => v.Note).HasMaxLength(250);
        builder.Property(v => v.Role).HasMaxLength(250);
    }

    public string TrimLength(string value)
    {
        string trimmed = value?.Trim();

        return trimmed is { Length: > 250 } ? trimmed[..250] : trimmed;
    }
}