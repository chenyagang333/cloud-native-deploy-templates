export interface InfoCardData {
  icon?: string
  iconUrl?: string
  title: string
  subtitle: string
  link: string
}

export interface ProductPage {
  title: string
  link: string
}

export interface ProductDefinition {
  iconUrl?: string
  title: string
  subtitle: string
  link: string
  pages: ProductPage[]
}
